/** Own a 2D surface with the requested exact size. It can become a GPU image
 * later or stay a short-lived browser readback workspace. */
export function modelTextureCanvas(width: number, height: number) {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('Texture Set pixels require a 2D canvas.')
  return { canvas, context }
}

/** Resample a borrowed project image into a detached top-left RGBA8 buffer. */
export function readModelTexturePixels(image: CanvasImageSource, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const { context } = modelTextureCanvas(width, height)
  context.drawImage(image, 0, 0, width, height)
  return context.getImageData(0, 0, width, height).data
}
