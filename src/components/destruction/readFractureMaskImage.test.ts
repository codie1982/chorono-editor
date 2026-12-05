import { afterEach, expect, it, vi } from 'vitest'
import { assetSourcePool } from '@/lib/asset/sources'
import { visualAssetService } from '@/lib/asset/visual/VisualAssetService'
import type { VisualLease } from '@/lib/asset/visual/types'
import { renderSurfacePool } from '@/lib/render/resources/CanvasSurfacePool'
import { editorResourceBudget } from '@/lib/resources/budget'
import type { Asset } from '@/lib/types'
import { withFractureMaskImage } from '@/lib/fracture/readFractureMaskImage'

const mask: Asset = { id: 'mask', name: 'Mask', type: 'image', url: 'data:image/png;base64,iVBORw0KGgo=' }

afterEach(() => vi.restoreAllMocks())

/** A controlled decoder lease lets the test settle native work after cancel. */
function imageLease(width: number, height: number): VisualLease {
  return {
    value: { width, height, element: {} as HTMLImageElement, ready: Promise.resolve(), dispose: vi.fn() },
    retain: vi.fn(),
    release: vi.fn(),
  }
}

it('pins the original URL during decode and releases a cancelled late image without allocating readback', async () => {
  const image = imageLease(2, 1)
  const references = assetSourcePool.getSnapshot().references
  const source = assetSourcePool.create(new Blob(['mask']))
  let deliver!: (result: VisualLease) => void
  const decoded = new Promise<VisualLease>(resolve => { deliver = resolve })
  vi.spyOn(visualAssetService, 'acquire').mockReturnValue(decoded)
  const allocateSurface = vi.spyOn(renderSurfacePool, 'acquire')
  const abort = new AbortController(), useRaster = vi.fn()
  try {
    const pending = withFractureMaskImage({ ...mask, url: source.url }, 'revision-1',
      { signal: abort.signal, reportProgress: vi.fn() }, useRaster)
    expect(assetSourcePool.getSnapshot().references).toBe(references + 2)
    source.release()
    expect(assetSourcePool.getSnapshot().references).toBe(references + 1)
    abort.abort()
    deliver(image)
    await expect(pending).rejects.toHaveProperty('name', 'AbortError')
    expect(assetSourcePool.getSnapshot().references).toBe(references)
    expect(image.release).toHaveBeenCalledOnce()
    expect(allocateSurface).not.toHaveBeenCalled()
    expect(useRaster).not.toHaveBeenCalled()
  } finally { source.release() }
})

it('passes original RGBA into the job and releases its reservation when the worker rejects', async () => {
  const image = imageLease(2, 1)
  vi.spyOn(visualAssetService, 'acquire').mockResolvedValue(image)
  const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
  const drawImage = vi.fn(), getImageData = vi.fn(() => ({ data: rgba })), releaseSurface = vi.fn()
  const surface = vi.spyOn(renderSurfacePool, 'acquire').mockReturnValue({
    canvas: {} as HTMLCanvasElement,
    context: { drawImage, getImageData } as unknown as CanvasRenderingContext2D,
    release: releaseSurface,
  })
  const before = editorResourceBudget.getSnapshot().chargedBytes
  const context = { signal: new AbortController().signal, reportProgress: vi.fn() }
  await expect(withFractureMaskImage(mask, 'raster-revision', context, async raster => {
    expect(raster).toEqual({ width: 2, height: 1, assetRevision: 'raster-revision', rgba })
    expect(editorResourceBudget.getSnapshot().chargedBytes).toBe(before + rgba.byteLength)
    expect(image.release).toHaveBeenCalledOnce()
    expect(releaseSurface).toHaveBeenCalledOnce()
    throw new Error('Worker stopped')
  })).rejects.toThrow('Worker stopped')
  expect(surface).toHaveBeenCalledWith(2, 1)
  expect(drawImage).toHaveBeenCalledWith(image.value.element, 0, 0)
  expect(getImageData).toHaveBeenCalledWith(0, 0, 2, 1, { colorSpace: 'srgb' })
  expect(editorResourceBudget.getSnapshot().chargedBytes).toBe(before)
})

it('refuses unsupported types and oversized images before native decode', async () => {
  const decode = vi.spyOn(visualAssetService, 'acquire')
  const context = { signal: new AbortController().signal, reportProgress: vi.fn() }
  const useRaster = vi.fn()
  await expect(withFractureMaskImage({ ...mask, type: 'video' }, 'revision', context, useRaster)).rejects.toThrow('Choose an image')
  await expect(withFractureMaskImage({ ...mask, width: 1025 }, 'revision', context, useRaster)).rejects.toThrow('1024 × 1024')
  expect(decode).not.toHaveBeenCalled()
  const oversized = imageLease(1, 1025)
  decode.mockResolvedValue(oversized)
  const allocateSurface = vi.spyOn(renderSurfacePool, 'acquire')
  await expect(withFractureMaskImage(mask, 'revision', context, useRaster)).rejects.toThrow('1024 × 1024')
  expect(oversized.release).toHaveBeenCalledOnce()
  expect(allocateSurface).not.toHaveBeenCalled()
  expect(useRaster).not.toHaveBeenCalled()
})
