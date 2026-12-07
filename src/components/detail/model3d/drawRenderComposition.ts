/** Draw ordered, verified PNG frames in one raster. Each decoded bitmap is
 * released before loading the next layer. Transparent PNGs use source-over. */
export async function drawRenderComposition(canvas: HTMLCanvasElement, frames: readonly { jobId: string; index: number }[],
  read: (jobId: string, index: number) => Promise<Uint8Array>, signal: AbortSignal, opaque = false): Promise<void> {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Unable to open the composition canvas.')
  const { width, height } = canvas
  context.clearRect(0, 0, width, height)
  if (opaque) {
    context.fillStyle = '#000'
    context.fillRect(0, 0, width, height)
  }
  for (const { jobId, index } of frames) {
    signal.throwIfAborted()
    const png = await read(jobId, index)
    signal.throwIfAborted()
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }))
    try {
      signal.throwIfAborted()
      const scale = Math.min(width / bitmap.width, height / bitmap.height)
      const w = bitmap.width * scale, h = bitmap.height * scale
      context.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h)
    } finally { bitmap.close() }
  }
}

/** Encode one composed frame for bounded upload to the native delivery. */
export async function compositionPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Unable to encode the composed frame.')
  return new Uint8Array(await blob.arrayBuffer())
}
