import { describe, expect, it, vi } from 'vitest'
import { emptyScene } from '../../defaults'
import { ResourceBudget } from '../../resources/budget'
import { OutputResources } from '../resources'
import type { DesktopFrameStream } from './DesktopFrameStream'
import { renderVideoInScope } from './IntegratedVideoOutput'

const raster = vi.hoisted(() => vi.fn())
vi.mock('../raster/renderRasterFrame', () => ({ renderRasterFrame: raster }))

/** Force the stream with a small byte limit and two frames at [500, 1000).
 * Real output leases make leaks visible even when native work is simulated. */
function setup() {
  const scene = emptyScene()
  Object.assign(scene.composition, { width: 32, height: 32, durationMs: 2000 })
  const budget = new ResourceBudget({ maxBytes: 2048 })
  const owner = new OutputResources({ budget })
  const controller = new AbortController()
  const order: string[] = []
  raster.mockImplementation(async (_, { timeMs }) => {
    order.push('sample ' + timeMs)
    return { blob: new Blob([String(timeMs)]), warnings: ['preview'] }
  })
  const host = {
    beginFrameStream: vi.fn(async () => 'current'),
    putComposite: vi.fn(async (token: string, index: number, buffer: Uint8Array) => {
      await Promise.resolve()
      order.push([token, index, new TextDecoder().decode(buffer)].join(' '))
    }),
    finishFrameStream: vi.fn(async () => ({
      bytes: new Uint8Array(128), format: 'mov', codec: 'hevc', frameCount: 2,
    })),
    cancelExport: vi.fn(async () => {}),
  } satisfies DesktopFrameStream
  const run = () => owner.run((scope, signal) => renderVideoInScope(scene, {
    encoder: { available: true, integrated: true, message: '', profiles: [{ format: 'mov', codec: 'hevc', audio: true }] },
    fps: 4, startTimeMs: 500, endTimeMs: 1000, delivery: { format: 'mov', codec: 'hevc' },
    frameStream: host, onFinishing: () => order.push('finish'),
  }, scope, signal, undefined, 1024), { signal: controller.signal })
  return { host, controller, order, run, budget }
}

describe('integrated desktop movie delivery', () => {
  it('awaits each PNG, preserves the source clock and returns one bounded movie', async () => {
    const { host, order, run, budget } = setup()
    const result = await run()
    expect(host.beginFrameStream).toHaveBeenCalledWith(expect.objectContaining({
      width: 32, height: 32, durationMs: 500, fps: 4, frameCount: 2, maxBytes: 1024,
    }))
    expect(order).toEqual(['sample 500', 'current 0 500', 'sample 750', 'current 1 750', 'finish'])
    expect(result.value).toMatchObject({ frameCount: 2, warnings: ['preview'], codec: 'hevc', artifact: 'mov' })
    expect(result.value.blob.type).toBe('video/quicktime')
    expect(budget.getSnapshot().chargedBytes).toBe(129)
    result.release()
    expect(budget.getSnapshot().chargedBytes).toBe(0)
    expect(host.cancelExport).not.toHaveBeenCalled()
  })

  it('cancels the current token once on abort during upload and stops sampling', async () => {
    const { host, run, controller } = setup()
    host.putComposite.mockImplementationOnce(async () => controller.abort())
    await expect(run()).rejects.toThrow()
    expect(host.putComposite).toHaveBeenCalledTimes(1)
    expect(host.finishFrameStream).not.toHaveBeenCalled()
    expect(host.cancelExport).toHaveBeenCalledExactlyOnceWith('current')
  })

  it('disposes a failed movie without retrying as a ZIP', async () => {
    const { host, run, budget } = setup()
    host.finishFrameStream.mockRejectedValueOnce(Error('encode failed'))
    await expect(run()).rejects.toThrow('encode failed')
    expect(host.cancelExport).toHaveBeenCalledExactlyOnceWith('current')
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('rejects a substituted codec before publishing', async () => {
    const { host, run, budget } = setup()
    host.finishFrameStream.mockResolvedValueOnce({ bytes: new Uint8Array(128), format: 'mov', codec: 'h264', frameCount: 2 })
    await expect(run()).rejects.toThrow('Invalid desktop movie')
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })
})
