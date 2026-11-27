import { readImageHeader, requireFrameBytes } from '../../asset/metadata'

export const LOTTIE_IMAGE_BYTES = 16 * 1024 ** 2
export const LOTTIE_IMAGES_BYTES = 32 * 1024 ** 2

const imageTypes = {
  png: { extension: 'png', mimeType: 'image/png' },
  jpeg: { extension: 'jpg', mimeType: 'image/jpeg' },
  webp: { extension: 'webp', mimeType: 'image/webp' },
} as const

/** Read bounded raster dimensions from the original bytes. Accept the still
 * formats shared with the package writer and reject opaque or animated codecs. */
export function lottieRaster(bytes: Uint8Array) {
  const { format, width, height } = readImageHeader({ data: bytes, complete: true })
  if ((format !== 'png' && format !== 'jpeg' && format !== 'webp') || width === null || height === null)
    throw new Error('Lottie images must be PNG, JPEG or WebP.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (format === 'webp' && bytes.length >= 30 && view.getUint32(12) === 0x56503858 && (bytes[20] & 2))
    throw new Error('Animated WebP requires conversion to a still image.')
  if (format === 'png') {
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const chunk = view.getUint32(offset + 4)
      if (chunk === 0x6163544c) throw new Error('Animated PNG requires conversion to a still image.')
      if (chunk === 0x49444154) break
      offset += 12 + view.getUint32(offset)
    }
  }
  requireFrameBytes(width, height, undefined, 'Lottie image')
  return { ...imageTypes[format], width, height }
}
