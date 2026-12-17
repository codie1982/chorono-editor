import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { MCPHost } from '@/lib/mcp/editor'
import { useMCPBridge } from './useMCPBridge'

const milestone = vi.hoisted(() => vi.fn())
vi.mock('@/lib/editor/analytics', () => ({ editorAnalytics: { milestone } }))
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

/** Mount only the bridge with a minimal editor, exercising real React effect cleanup. */
async function mount(desktop: boolean) {
  let bridge!: ReturnType<typeof useMCPBridge>
  const host = { editor: { getScene: () => ({ composition: { id: 'Test' } }),
    getCommittedHistory: () => ({ workspace2D: { activeId: 'scene-test' } }) },
    isolateTimelines: vi.fn(), setRuntimeTest: vi.fn() } as unknown as MCPHost
  function Host() { bridge = useMCPBridge(host, '2d', desktop); return null }
  let root!: ReturnType<typeof create>
  await act(async () => { root = create(<Host />) })
  return { get bridge() { return bridge }, unmount: () => act(() => root.unmount()) }
}

it('keeps web mounts and programmatic connection attempts completely idle', async () => {
  const fetcher = vi.fn(async () => Response.json({ enabled: true }))
  vi.stubGlobal('fetch', fetcher)
  const ui = await mount(false)
  try {
    await act(async () => { await ui.bridge.connect(); await ui.bridge.disconnect() })
    expect(ui.bridge.enabled).toBe(false)
    expect(ui.bridge.connected).toBe(false)
    expect(fetcher).not.toHaveBeenCalled()
    expect(milestone).not.toHaveBeenCalled()
  } finally { ui.unmount() }
})

it('drops late pairing responses and never starts polling after disconnect', async () => {
  let finish!: (response: Response) => void
  const waiting = new Promise<Response>(resolve => { finish = resolve })
  const fetcher = vi.fn(async (_url: string, options: RequestInit) =>
    !options.body ? Response.json({ enabled: true }) : JSON.parse(String(options.body)).op === 'pair' ? waiting : Response.json({ ok: true }))
  vi.stubGlobal('fetch', fetcher)
  const ui = await mount(true)
  try {
    expect(ui.bridge.enabled).toBe(true)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await act(async () => {
      const connecting = ui.bridge.connect()
      await ui.bridge.disconnect()
      finish(Response.json({ id: 'late', token: 'test' }))
      await connecting
    })
    expect(ui.bridge.connected).toBe(false)
    expect(fetcher.mock.calls.some(([url]) => url.includes('sessionId='))).toBe(false)
    expect(milestone).not.toHaveBeenCalled()
  } finally { ui.unmount() }
})
