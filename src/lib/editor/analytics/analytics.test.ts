import { describe, expect, it, vi } from 'vitest'
import { EditorAnalytics, type AnalyticsTransport } from './EditorAnalytics'
import { ANALYTICS_CONSENT_KEY, analyticsEligible, type AnalyticsEnvironment } from './policy'

const production: AnalyticsEnvironment = { production: true, enabled: true, automated: false,
  desktop: false, hostname: 'editor.example.org', protocol: 'https:' }

/** In-memory transport cannot contact Google; callbacks model late script loads. */
function harness() {
  const values = new Map<string, string>()
  let ready = () => {}, failed = () => {}, eligible = true, storageFailed = false, time = 0
  const transport = { start: vi.fn((onReady, onFailed) => { ready = onReady; failed = onFailed }),
    stop: vi.fn(), send: vi.fn() } satisfies AnalyticsTransport
  const storage = {
    getItem: (key: string) => { if (storageFailed) throw Error('blocked'); return values.get(key) ?? null },
    setItem: (key: string, value: string) => { if (storageFailed) throw Error('blocked'); values.set(key, value) },
  }
  const analytics = new EditorAnalytics(storage, transport, () => eligible, () => time)
  return { values, transport, analytics, storage, ready: () => ready(), failed: () => failed(),
    getReady: () => ready, allow: () => { analytics.start(); analytics.setConsent('allowed'); ready() },
    time: (value: number) => { time = value }, eligible: (value: boolean) => { eligible = value },
    failStorage: () => { storageFailed = true } }
}

describe('production editor eligibility', () => {
  it.each(['localhost', 'LOCALHOST', 'localhost.', 'preview.localhost', '127.0.0.1', '127.0.2.1', '::1', '[::1]', '0.0.0.0'])('excludes browser loopback %s even in production builds', hostname => {
    expect(analyticsEligible({ ...production, hostname })).toBe(false)
  })
  it('includes packaged production users on loopback and excludes smoke/test desktop launches', () => {
    const desktop = { ...production, desktop: true, hostname: '127.0.0.1', protocol: 'http:' }
    expect(analyticsEligible({ ...desktop, desktopEnvironment: 'production' })).toBe(true)
    for (const desktopEnvironment of [undefined, 'test', 'development', 'unknown'])
      expect(analyticsEligible({ ...desktop, desktopEnvironment })).toBe(false)
  })
  it('requires explicit configuration, production, HTTPS for web, and no automation', () => {
    expect(analyticsEligible(production)).toBe(true)
    for (const override of [{ production: false }, { enabled: false }, { automated: true }, { protocol: 'http:' }])
      expect(analyticsEligible({ ...production, ...override })).toBe(false)
  })
})

describe('usage analytics consent and lifecycle', () => {
  it('reports fixed desktop workspace transitions and catalogued commands only after consent', () => {
    const h = harness(); h.analytics.start()
    h.analytics.workspace('3d', 'home'); h.analytics.command('add_layer', '2d')
    expect(h.transport.send).not.toHaveBeenCalled()
    h.analytics.setConsent('allowed'); h.ready()
    h.analytics.workspace('texture', '3d_uv')
    h.analytics.workspace('game', 'texture')
    h.analytics.workspace('game', 'game')
    h.analytics.command('move_keyframe', '3d_animation')
    // Intentional invalid runtime value: no free-form command names enter GA4.
    h.analytics.command('private asset name' as never, '2d')
    expect(h.transport.send.mock.calls).toEqual([
      ['editor_open', {}],
      ['workspace_changed', { workspace: 'texture', previous_workspace: '3d_uv', editor_mode: 'texture', interaction_source: 'user' }],
      ['workspace_changed', { workspace: 'game', previous_workspace: 'texture', editor_mode: 'game', interaction_source: 'user' }],
      ['editor_command_used', { editor_command: 'move_keyframe', workspace: '3d_animation', editor_mode: '3d', interaction_source: 'user' }],
    ])
    h.analytics.setConsent('denied')
    h.analytics.command('undo', '2d')
    expect(h.transport.send).toHaveBeenCalledTimes(4)
  })
  it('separates human and MCP selections without accepting arbitrary origin or target strings', () => {
    const h = harness(); h.analytics.start()
    h.analytics.selected('layer', '2d', 'mcp')
    h.analytics.setConsent('allowed'); h.ready()
    h.analytics.selected('layer', '2d', 'user')
    h.analytics.selected('layer', '2d', 'mcp')
    h.analytics.selected('model_object', '3d_modeling', 'user')
    h.analytics.selected('game_actor', 'game', 'user')
    h.analytics.selected('private object id' as never, 'game', 'user')
    h.analytics.selected('layer', '2d', 'private client name' as never)
    const layer = { selection_kind: 'layer', workspace: '2d', editor_mode: '2d' }
    expect(h.transport.send.mock.calls).toEqual([
      ['editor_open', {}],
      ['object_selected', { ...layer, interaction_source: 'user' }],
      ['object_selected', { ...layer, interaction_source: 'mcp' }],
      ['object_selected', { selection_kind: 'model_object', workspace: '3d_modeling', editor_mode: '3d', interaction_source: 'user' }],
      ['object_selected', { selection_kind: 'game_actor', workspace: 'game', editor_mode: 'game', interaction_source: 'user' }],
    ])
  })

  it('keeps requested video distinct from a sequence fallback or render handoff', () => {
    const h = harness(); h.allow()
    const finish = h.analytics.beginOutput('video', '2d')
    h.time(9); finish('completed', { format: 'sequence', stage: 'handoff' })
    expect(h.transport.send).toHaveBeenLastCalledWith('export_completed', {
      format: 'video', delivered_format: 'sequence', delivery_stage: 'handoff',
      editor_mode: '2d', workspace: '2d', interaction_source: 'user', duration_ms: 9,
    })
  })

  it('reports dedicated creation events for both human commands and MCP commands', () => {
    const h = harness(); h.allow()
    h.analytics.command('create_timeline', '2d', 'user')
    h.analytics.command('create_state_machine', '2d', 'mcp')
    h.analytics.command('add_parameter_wire', '2d', 'mcp')
    expect(h.transport.send.mock.calls.slice(1).filter(([name]) => name !== 'editor_command_used')).toEqual([
      ['timeline_created', { workspace: '2d', editor_mode: '2d', interaction_source: 'user' }],
      ['state_machine_created', { workspace: '2d', editor_mode: '2d', interaction_source: 'mcp' }],
      ['parameter_wire_created', { workspace: '2d', editor_mode: '2d', interaction_source: 'mcp' }],
    ])
  })

  it('reports fixed project failure categories without leaking error text or unknown events', () => {
    const h = harness(); h.analytics.start()
    h.analytics.projectFailed('open', 'scene-json', 'open_error')
    h.analytics.setConsent('allowed'); h.ready()
    h.analytics.projectFailed('save', 'folder', 'disk_conflict')
    h.analytics.projectFailed('save', 'folder', '/private/folder' as never)
    h.analytics.milestone('private job name' as never, '3d_render')
    h.analytics.milestone('model_render_submitted', '3d_render')
    expect(h.transport.send.mock.calls).toEqual([
      ['editor_open', {}],
      ['project_save_failed', { source: 'folder', failure_reason: 'disk_conflict', interaction_source: 'user' }],
      ['model_render_submitted', { workspace: '3d_render', editor_mode: '3d', interaction_source: 'user' }],
    ])
  })

  it('never starts a tag before durable opt-in and discards unready events', () => {
    const h = harness(); h.analytics.start()
    h.analytics.project('created', 'new'); h.analytics.imported('image/png')
    h.analytics.beginOutput('png')('completed')
    expect(h.transport.start).not.toHaveBeenCalled(); expect(h.transport.send).not.toHaveBeenCalled()
    h.analytics.setConsent('allowed'); h.analytics.project('opened', 'folder')
    expect(h.transport.start).toHaveBeenCalledTimes(1); expect(h.transport.send).not.toHaveBeenCalled()
    h.ready()
    expect(h.transport.send).toHaveBeenCalledExactlyOnceWith('editor_open', {})
  })
  it.each(['denied', 'dismissed'] as const)('remembers %s without loading a tag on a later mount', choice => {
    const h = harness(); h.analytics.start(); h.analytics.setConsent(choice); h.analytics.stop(); h.analytics.start()
    expect(h.analytics.getSnapshot().choice).toBe(choice); expect(h.transport.start).not.toHaveBeenCalled()
  })
  it('asks for a new decision when an older profile allowed the previous property', () => {
    const h = harness()
    h.values.set('chorono.editor.analytics.v1.G-XGVK2MVVP2', 'allowed')
    h.analytics.start()
    expect(h.analytics.getSnapshot().choice).toBe('unknown')
    expect(h.transport.start).not.toHaveBeenCalled()
  })

  it('keeps stored opt-in dormant in development/test and when eligibility changes', () => {
    const h = harness(); h.values.set(ANALYTICS_CONSENT_KEY, 'allowed'); h.eligible(false); h.analytics.start()
    expect(h.transport.start).not.toHaveBeenCalled()
    h.eligible(true); h.analytics.synchronize(); h.ready(); h.eligible(false); h.analytics.project('opened', 'folder')
    expect(h.analytics.getSnapshot().status).toBe('off')
    expect(h.transport.send).toHaveBeenCalledTimes(1)
  })
  it('revokes on another tab clearing storage and ignores late script callbacks', () => {
    const h = harness(); h.analytics.start(); h.analytics.setConsent('allowed')
    const late = h.getReady(); h.values.clear(); h.analytics.synchronize(); late()
    expect(h.analytics.getSnapshot().choice).toBe('unknown'); expect(h.transport.send).not.toHaveBeenCalled()
  })
  it('fails closed when reads, writes or persistence verification fail', () => {
    const h = harness(); h.allow(); h.failStorage(); h.analytics.project('opened', 'folder')
    expect(h.analytics.getSnapshot().storageAvailable).toBe(false); expect(h.transport.send).toHaveBeenCalledTimes(1)
    const bad = new EditorAnalytics({ getItem: () => null, setItem: () => {} }, h.transport, () => true, () => 0)
    bad.start(); bad.setConsent('allowed'); expect(bad.getSnapshot().storageAvailable).toBe(false)
  })
  it('does not re-prompt or retry indefinitely when the tag is blocked', () => {
    const h = harness(); h.analytics.start(); h.analytics.setConsent('allowed'); h.failed()
    h.analytics.project('opened', 'folder')
    expect(h.analytics.getSnapshot()).toMatchObject({ choice: 'allowed', status: 'failed' })
    expect(h.transport.start).toHaveBeenCalledTimes(1); expect(h.transport.send).not.toHaveBeenCalled()
  })
  it('counts one open per page and bounded idempotent output lifecycles', () => {
    const h = harness(); h.allow(); const finish = h.analytics.beginOutput('video')
    h.time(145.6); finish('completed'); finish('failed')
    expect(h.transport.send).toHaveBeenNthCalledWith(3, 'export_completed', { format: 'video', duration_ms: 146 })
    h.analytics.setConsent('denied'); h.analytics.setConsent('allowed'); h.ready()
    expect(vi.mocked(h.transport.send).mock.calls.filter(([name]) => name === 'editor_open')).toHaveLength(1)
  })
  it('does not send late output completion across consent revocation/regrant or disposal', () => {
    const h = harness(); h.allow(); const finish = h.analytics.beginOutput('png')
    h.analytics.setConsent('denied'); h.analytics.setConsent('allowed'); h.ready(); finish('completed')
    const finish2 = h.analytics.beginOutput('svg'); h.analytics.stop(); finish2('cancelled')
    expect(vi.mocked(h.transport.send).mock.calls.map(([name]) => name)).toEqual(['editor_open', 'export_started', 'export_started'])
  })
  it('projects only fixed labels and never arbitrary MIME/file/source content', () => {
    const h = harness(); h.allow()
    h.analytics.imported('PRIVATE_PROJECT_NAME'); h.analytics.imported('__proto__'); h.analytics.imported('image/svg+xml')
    h.analytics.project('saved', 'folder'); h.analytics.workspace('3d'); h.analytics.workspace('/private/project' as never)
    const calls = vi.mocked(h.transport.send).mock.calls
    expect(calls[1]).toEqual(['asset_imported', { format: 'other' }])
    expect(calls[2]).toEqual(['asset_imported', { format: 'other' }])
    expect(calls[3]).toEqual(['asset_imported', { format: 'svg' }])
    expect(JSON.stringify(calls)).not.toMatch(/PRIVATE|private|project_name|filename|path|error_message/)
  })
  it('isolates failed delivery and UI observers from editor actions', () => {
    const h = harness(); h.analytics.subscribe(() => { throw Error('UI failed') }); h.allow()
    vi.mocked(h.transport.send).mockImplementation(() => { throw Error('offline') })
    expect(() => h.analytics.project('created', 'new')).not.toThrow()
  })
})
