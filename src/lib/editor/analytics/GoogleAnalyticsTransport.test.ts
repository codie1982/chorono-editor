import { describe, expect, it, vi } from 'vitest'
import { GoogleAnalyticsTransport } from './GoogleAnalyticsTransport'
import { ANALYTICS_DISABLE_FLAG, EDITOR_MEASUREMENT_ID } from './policy'

/** Minimal DOM boundary records the script without executing third-party code. */
function browser() {
  const script = { onload: null as null | (() => void), onerror: null as null | (() => void), remove: vi.fn(), src: '', referrerPolicy: '' }
  const cookies = ['unrelated=keep', 'chorono_editor_ga=value', 'chorono_editor_ga_QRZXFTZG10=value']
  const cleared: string[] = []
  const document = { createElement: vi.fn(() => script), head: { appendChild: vi.fn() },
    get cookie() { return cookies.join(';') }, set cookie(value: string) { cleared.push(value) } }
  const host = {} as Window & { choronoEditorDataLayer: unknown[][]; [ANALYTICS_DISABLE_FLAG]: boolean }
  const transport = new GoogleAnalyticsTransport(host, document as unknown as Document, '0.6.0', 'desktop')
  return { transport, host, script, document, cleared }
}

describe('Google tag transport boundary', () => {
  it('configures the dedicated property without source URL/title/referrer or automatic page views', () => {
    const h = browser(), ready = vi.fn(); h.transport.start(ready, vi.fn())
    expect(h.script.src).toContain(`id=${EDITOR_MEASUREMENT_ID}&l=choronoEditorDataLayer`)
    expect(h.script.referrerPolicy).toBe('no-referrer')
    const [consent, , config] = h.host.choronoEditorDataLayer.map(command => Array.from(command))
    expect(consent).toEqual(['consent', 'default', {
      analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    }])
    expect(config).toEqual(['config', EDITOR_MEASUREMENT_ID, expect.objectContaining({ send_page_view: false,
      page_location: 'https://www.chorono.com/editor', page_title: 'Chorono Editor', page_referrer: '',
      app_version: '0.6.0', editor_version: '0.6.0', editor_platform: 'desktop', allow_google_signals: false, allow_ad_personalization_signals: false })])
    h.transport.send('project_created', { source: 'folder' }); expect(h.host.choronoEditorDataLayer).toHaveLength(3)
    h.script.onload?.(); expect(ready).toHaveBeenCalledOnce()
    h.transport.send('project_created', { source: 'folder' })
    expect(Array.from(h.host.choronoEditorDataLayer[3])).toEqual(['event', 'project_created', { source: 'folder', send_to: EDITOR_MEASUREMENT_ID }])
  })
  it('disables loaded/late tags and removes only its own cookies and commands on revoke', () => {
    const h = browser(); h.transport.start(vi.fn(), vi.fn()); h.script.onload?.(); h.transport.stop(true)
    expect(h.host[ANALYTICS_DISABLE_FLAG]).toBe(true); expect(h.script.onload).toBeNull()
    expect(h.script.remove).toHaveBeenCalledOnce(); expect(h.host.choronoEditorDataLayer).toEqual([])
    expect(h.cleared).toHaveLength(2); expect(h.cleared.join(';')).not.toContain('unrelated')
    h.transport.send('editor_open', {}); expect(h.host.choronoEditorDataLayer).toEqual([])
  })
  it('preserves returning-user cookies on unmount and reuses the evaluated tag after regrant', () => {
    const h = browser(); h.transport.start(vi.fn(), vi.fn()); h.script.onload?.(); h.transport.stop()
    expect(h.cleared).toEqual([])
    const ready = vi.fn(); h.transport.start(ready, vi.fn())
    expect(h.document.createElement).toHaveBeenCalledOnce(); expect(ready).toHaveBeenCalledOnce()
    expect(h.host[ANALYTICS_DISABLE_FLAG]).toBe(false)
  })
  it('cleans up a script failure and reports it once', () => {
    const h = browser(), failed = vi.fn(); h.transport.start(vi.fn(), failed); h.script.onerror?.()
    expect(failed).toHaveBeenCalledOnce(); expect(h.host[ANALYTICS_DISABLE_FLAG]).toBe(true)
  })
})
