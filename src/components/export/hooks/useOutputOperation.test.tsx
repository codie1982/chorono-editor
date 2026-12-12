import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { useOutputOperation } from './useOutputOperation'
import type { ResourceLease } from '@/lib/resources/residency'

const measured = vi.hoisted(() => ({ begin: vi.fn(), finish: vi.fn() }))
vi.mock('@/lib/editor/analytics', () => ({ editorAnalytics: { beginOutput: measured.begin } }))
vi.mock('@/lib/export/resources', () => ({
  consumeOutput: async (lease: ResourceLease<unknown>, consume: (value: unknown, signal: AbortSignal) => Promise<void>, options: { signal: AbortSignal }) => {
    await consume(lease.value, options.signal)
    // Real output scope checks cancellation again after the consumer settles.
    if (options.signal.aborted) throw new DOMException('Cancelled', 'AbortError')
  },
}))

let root: ReactTestRenderer | undefined
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; vi.clearAllMocks() })

/** Mount the real hook; its transport is isolated from browser globals/Google. */
function mount() {
  measured.begin.mockReturnValue(measured.finish)
  let operation!: ReturnType<typeof useOutputOperation>
  function Host() { operation = useOutputOperation(); return null }
  act(() => { root = create(<Host />) })
  return () => operation
}

describe('output analytics at the UI ownership boundary', () => {
  it('counts a completed download when its success callback unmounts its dialog', async () => {
    const operation = mount(), release = vi.fn()
    const lease = { value: 'download', release } as unknown as ResourceLease<string>
    await act(async () => {
      await operation().run(async () => lease, () => { root!.unmount(); root = undefined }, vi.fn(), 'png')
    })
    expect(measured.begin).toHaveBeenCalledExactlyOnceWith('png', '2d')
    expect(measured.finish).toHaveBeenCalledExactlyOnceWith('completed'); expect(release).toHaveBeenCalledOnce()
  })
  it('deduplicates active requests and reports cancellation only after producer settlement', async () => {
    const operation = mount(), consume = vi.fn(), release = vi.fn()
    let settle!: (lease: ResourceLease<string>) => void
    const pending = new Promise<ResourceLease<string>>(resolve => { settle = resolve })
    let run!: Promise<void>
    act(() => { run = operation().run(() => pending, consume, vi.fn(), 'sequence') })
    await act(async () => { await operation().run(() => pending, consume, vi.fn(), 'sequence'); operation().cancel() })
    expect(measured.begin).toHaveBeenCalledOnce(); expect(measured.finish).not.toHaveBeenCalled()
    await act(async () => { settle({ value: 'late', release } as unknown as ResourceLease<string>); await run })
    expect(consume).not.toHaveBeenCalled(); expect(measured.finish).toHaveBeenCalledExactlyOnceWith('cancelled')
    expect(release).toHaveBeenCalledOnce()
  })
  it('reports failures without passing the error message to analytics', async () => {
    const operation = mount(), onError = vi.fn()
    await act(async () => {
      await operation().run(async () => { throw Error('/private/project.mov failed') }, vi.fn(), onError, 'video')
    })
    expect(onError).toHaveBeenCalledWith('/private/project.mov failed')
    expect(measured.finish).toHaveBeenCalledExactlyOnceWith('failed')
  })
})
