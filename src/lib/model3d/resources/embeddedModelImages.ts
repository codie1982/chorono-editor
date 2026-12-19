import type { Texture } from 'three'
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js'

/** Keep original bytes and dimensions. Decoding a large embedded map through
 * a second blob URL can fail independently of the GLB download on Desktop.
 * Leave sampling, UV sets, color-space tagging and material binding to glTF.
 * Supported Chromium versions can decode directly from the bounded view. */
export function useEmbeddedModelImages(parser: GLTFParser, TextureType: typeof Texture,
  signal: AbortSignal, failed: (reason: unknown) => void) {
  if (typeof ImageDecoder === 'undefined') return
  const fallback = parser.loadImageSource.bind(parser)
  const textures = new Map<number, Promise<Texture>>()
  // One native image job at a time, even if a PBR material asks for three.
  let idle = Promise.resolve()
  parser.loadImageSource = (index, loader) => {
    const image = parser.json.images[index]
    if (!Number.isInteger(image?.bufferView) || !['image/png', 'image/jpeg', 'image/webp'].includes(image.mimeType))
      return fallback(index, loader)
    const existing = textures.get(index)
    if (existing) return existing.then(texture => texture.clone())
    const result = idle.then(async () => {
      signal.throwIfAborted()
      const data = await parser.getDependency('bufferView', image.bufferView)
      signal.throwIfAborted()
      const decoder = new ImageDecoder({ type: image.mimeType, data, colorSpaceConversion: 'none', preferAnimation: false })
      try {
        const { image: frame } = await decoder.decode({ frameIndex: 0 })
        try {
          signal.throwIfAborted()
          const bitmap = await createImageBitmap(frame, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
          const texture = new TextureType(bitmap)
          texture.userData = { ...image.extras, mimeType: image.mimeType }
          texture.needsUpdate = true
          return texture
        } finally { frame.close() }
      } finally { decoder.close() }
    })
    // GLTFLoader catches loadImageSource errors and substitutes null. Make
    // those failures visible to the resource owner before it admits a model.
    idle = result.then(() => {}, failed)
    textures.set(index, result)
    return result
  }
}
