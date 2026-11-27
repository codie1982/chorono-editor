import { requireFrameBytes } from '../../asset/metadata'
import { lottieRecord, type LottieRecord } from './LottieProperties'
import type { LottieImportImage } from './LottieImporter'
import { lottieRaster, LOTTIE_IMAGE_BYTES, LOTTIE_IMAGES_BYTES } from './LottieRaster'

export type StoreLottieImage = (blob: Blob, fileName: string, size: { width: number; height: number }) => string

export interface LottieImageFiles {
  resolve(base: unknown, path: string): string
  withBytes<T>(path: string, work: (bytes: Uint8Array<ArrayBuffer>) => T): Promise<T>
}

/** Resolve just the composition's top-level image references. Store each used
 * package image once. The Lottie record's logical w/h are layer dimensions;
 * bytes determine source dimensions and MIME. Missing/unsupported referenced
 * media aborts before publication. No network requests or source mutations. */
export async function readLottieImages(animation: LottieRecord, store: StoreLottieImage,
  options: { files?: LottieImageFiles; maxBytes?: number; allowWebp?: boolean } = {}): Promise<ReadonlyMap<string, LottieImportImage>> {
  const { files, maxBytes = LOTTIE_IMAGES_BYTES, allowWebp = true } = options
  if (!Array.isArray(animation.layers) || animation.layers.length > 1024)
    throw new Error('Invalid Lottie layer list or import limit exceeded.')
  const refs = new Set<string>()
  for (const value of animation.layers) {
    const layer = lottieRecord(value)
    if (layer.ty !== 2) continue
    if (typeof layer.refId !== 'string' || !layer.refId) throw new Error('A Lottie image layer is missing its asset reference.')
    refs.add(layer.refId)
  }
  const resolved = new Map<string, LottieImportImage>()
  if (!refs.size) return resolved
  if (!Array.isArray(animation.assets) || animation.assets.length > 4096)
    throw new Error('Invalid Lottie image asset list.')
  const records = new Map<string, LottieRecord>()
  for (const value of animation.assets) {
    const record = lottieRecord(value)
    if (typeof record.id !== 'string' || !refs.has(record.id)) continue
    if (records.has(record.id)) throw new Error(`Duplicate Lottie image reference: ${record.id}.`)
    records.set(record.id, record)
  }
  let total = 0
  const loaded = new Map<string, LottieImportImage>()
  for (const ref of Array.from(refs)) {
    const record = records.get(ref)
    if (!record || typeof record.p !== 'string' || !record.p) throw new Error(`Missing Lottie image asset: ${ref}.`)
    const embedded = record.p.startsWith('data:')
    if (!embedded && !files) throw new Error(`Lottie image must be embedded: ${ref}.`)
    const source = embedded ? record.p : files!.resolve(record.u ?? '', record.p)
    /** Validate and snapshot bytes before the archive borrow ends. */
    const save = (bytes: Uint8Array<ArrayBuffer>, fileName?: string): LottieImportImage => {
      if (bytes.byteLength > LOTTIE_IMAGE_BYTES || total + bytes.byteLength > maxBytes)
        throw new RangeError('Lottie linked images exceed the byte limit.')
      const info = lottieRaster(bytes)
      if (!allowWebp && info.extension === 'webp') throw new Error('After Effects bridge images must be PNG or JPEG.')
      total += bytes.byteLength
      const blob = new Blob([bytes], { type: info.mimeType })
      const name = fileName ?? `image-${loaded.size + 1}.${info.extension}`
      return { assetId: store(blob, name, info), width: info.width, height: info.height }
    }
    let image = loaded.get(source)
    if (!image) {
      image = embedded ? save(decodeDataImage(source, maxBytes - total))
        : await files!.withBytes(source, bytes => save(bytes, source.split('/').at(-1)))
      loaded.set(source, image)
    }
    const width = record.w ?? image.width, height = record.h ?? image.height
    if (typeof width !== 'number' || typeof height !== 'number') throw new Error(`Invalid Lottie image dimensions: ${ref}.`)
    requireFrameBytes(width, height, undefined, 'Lottie image layer')
    resolved.set(ref, { ...image, width, height })
  }
  return resolved
}

/** Decode base64 only after checking the projected allocation against both
 * caps. MIME is checked by the same byte reader used for packaged images. */
function decodeDataImage(uri: string, remaining: number): Uint8Array<ArrayBuffer> {
  const comma = uri.indexOf(',')
  if (comma < 0 || comma > 64 || !/^data:image\/(png|jpeg|webp);base64$/i.test(uri.slice(0, comma)))
    throw new Error('Unsupported embedded Lottie image type.')
  const encodedLength = uri.length - comma - 1
  if (Math.ceil(encodedLength * 3 / 4) > Math.min(LOTTIE_IMAGE_BYTES, remaining) + 2)
    throw new RangeError('Embedded Lottie image exceeds the byte limit.')
  const decoded = atob(uri.slice(comma + 1))
  return Uint8Array.from(decoded, character => character.charCodeAt(0))
}
