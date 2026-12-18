import type { RenderSample } from '@/lib/model3d/render/renderComposition'
import { visualizeCoverage } from '@/lib/model3d/render/renderPasses'

/** Draw ordered, verified PNG frames in one raster. Each decoded bitmap is
 * released before loading the next layer. Transparent PNGs use source-over. */
export async function drawRenderComposition(canvas: HTMLCanvasElement, frames: readonly RenderSample[],
  read: (jobId: string, index: number, variant?: import('@/lib/model3d/render/renderComposition').FrameVariant) => Promise<Uint8Array>, signal: AbortSignal, opaque = false): Promise<void> {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Unable to open the composition canvas.')
  const { width, height } = canvas
  context.clearRect(0, 0, width, height)
  if (opaque) {
    context.fillStyle = '#000'
    context.fillRect(0, 0, width, height)
  }
  /** Resolve and release at most one source bitmap at a time. For a mask
   * use native PNG coverage, never the opaque grayscale preview. */
  async function paint(target: CanvasRenderingContext2D, frame: RenderSample) {
    signal.throwIfAborted()
    const png = await read(frame.jobId, frame.index, frame.pass === 'visibleMask' ? 'maskCoverage' : frame.pass === 'dof' || frame.pass === 'clean' || frame.pass === 'outline'
      ? frame.pass : frame.focus || frame.ink ? { focus: frame.focus, ink:frame.ink } : undefined)
    signal.throwIfAborted()
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }))
    try {
      signal.throwIfAborted()
      const scale = Math.min(width / bitmap.width, height / bitmap.height)
      const w = bitmap.width * scale, h = bitmap.height * scale
      target.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h)
    } finally { bitmap.close() }
  }

  let scratch: HTMLCanvasElement | undefined
  for (const frame of frames) {
    context.save()
    try {
      context.globalAlpha = frame.opacity ?? 1
      context.globalCompositeOperation = frame.blend ?? 'source-over'
      if (!frame.mask && (!frame.pass || frame.pass === 'beauty' || frame.pass === 'dof' || frame.pass === 'clean' || frame.pass === 'outline')) {
        await paint(context, frame)
        continue
      }
      scratch ??= document.createElement('canvas')
      scratch.width = width
      scratch.height = height
      const layer = scratch.getContext('2d', { willReadFrequently: true })
      if (!layer) throw new Error('Unable to open the mask canvas.')
      await paint(layer, frame)
      if (frame.mask) {
        layer.globalCompositeOperation = frame.mask.invert ? 'destination-out' : 'destination-in'
        await paint(layer, frame.mask)
      } else {
        const pixels = layer.getImageData(0, 0, width, height)
        visualizeCoverage(pixels.data)
        layer.putImageData(pixels, 0, 0)
      }
      signal.throwIfAborted()
      context.drawImage(scratch, 0, 0)
    } finally { context.restore() }
  }
}

/** Encode one composed frame for bounded upload to the native delivery. */
export async function compositionPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Unable to encode the composed frame.')
  return new Uint8Array(await blob.arrayBuffer())
}
