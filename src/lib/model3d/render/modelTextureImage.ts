/** Images supported by both the GPU texture graph and the preview canvas.
 * Return borrowed decoded pixels and their native dimensions. */
export function modelTextureImage(image: unknown) {
  if (!(typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap)
    && !(typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement)
    && !(typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement)
    && !(typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas)) return
  const width = 'naturalWidth' in image ? image.naturalWidth : image.width
  const height = 'naturalHeight' in image ? image.naturalHeight : image.height
  if (width > 0 && height > 0) return { image, width, height }
}
