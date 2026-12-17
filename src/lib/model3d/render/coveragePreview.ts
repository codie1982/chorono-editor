import { visualizeCoverage } from './renderPasses'

/** Render PNG coverage to an opaque grayscale canvas. The caller owns the
 * source URL and returned canvas. Decoding errors leave the original intact. */
export async function coveragePreview(source: string) {
  const image = new Image()
  image.src = source
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Cannot display coverage.')
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  visualizeCoverage(pixels.data)
  context.putImageData(pixels, 0, 0)
  return canvas
}

/** Decode only the verified thumbnail for an MCP preview. Release the
 * transient URL even if decoding fails or the document was closed. */
export async function coverageThumbnail(bytes: Uint8Array): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  try {
    const canvas = await coveragePreview(url)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Cannot encode coverage.')
    return new Uint8Array(await blob.arrayBuffer())
  } finally { URL.revokeObjectURL(url) }
}
