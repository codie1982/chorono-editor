import { bakeTextureRows } from './previewTextureBake'
import { requireBakeOutputBytes, type TextureBakeOutputRequest } from './textureBakeOutput'

/** Encode the original-size result in the worker. Each batch borrows only
 * a small stripe before it is copied to the output canvas. Termination
 * cancels computation and PNG encoding together. */
self.onmessage = async (event: MessageEvent<TextureBakeOutputRequest>) => {
  const request = event.data
  const { width, height } = request
  try {
    requireBakeOutputBytes(width, height)
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The PNG encoder could not create the requested bake canvas.')
    const counts = bakeTextureRows(request, (row, pixels) => {
      const rows = pixels.length / (width * 4)
      context.putImageData(new ImageData(pixels, width, rows), 0, row)
      self.postMessage({ kind: 'progress', progress: (row + rows) / height })
    })
    if (!counts.hit) throw new Error('The full-resolution bake did not find a valid cage hit.')
    const png = await canvas.convertToBlob({ type: 'image/png' })
    canvas.width = canvas.height = 0
    const reader = new FileReader()
    const url = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error ?? new Error('The baked PNG could not be read.'))
      reader.readAsDataURL(png)
    })
    self.postMessage({ kind: 'result', result: { url, counts } })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
