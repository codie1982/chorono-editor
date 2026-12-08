import { readImageHeader } from '@/lib/asset/metadata'

export const NATIVE_RASTER_PREVIEW_MAX_BYTES = 8 * 1024 ** 2
export type NativeRasterPreviewMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/avif'

/** Only these raster extensions request a native thumbnail read. The bytes
 * must match the media type before entering the shared image decoder. */
export function nativeRasterPreviewMime(name: string): NativeRasterPreviewMime | undefined {
  const extension = name.match(/\.(png|jpe?g|webp|gif|avif)$/i)?.[1].toLowerCase()
  if (!extension) return
  const format = extension === 'jpg' ? 'jpeg' : extension
  return `image/${format}` as NativeRasterPreviewMime
}

/** Admit a matching image header without treating a filename as content.
 * The shared parser rejects malformed headers. AVIF uses the shared probe's
 * opaque-image budget after confirming its brand. */
export function matchesNativeRasterPreview(bytes: Uint8Array, mime: NativeRasterPreviewMime): boolean {
  if (bytes.length > NATIVE_RASTER_PREVIEW_MAX_BYTES) return false
  if (mime !== 'image/avif') return mime === `image/${readImageHeader({ data: bytes, complete: true }).format}`
  if (bytes.length < 16) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = view.getUint32(0)
  if (view.getUint32(4) !== 0x66747970 || end < 16 || end > bytes.length) return false
  // The ftyp box holds the major brand, a minor version, then compatible brands.
  for (let offset = 8; offset + 4 <= end; offset += 4) {
    if (offset === 12) continue
    const brand = view.getUint32(offset)
    if (brand === 0x61766966 || brand === 0x61766973) return true
  }
  return false
}
