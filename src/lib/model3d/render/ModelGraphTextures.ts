import { MathUtils, NoColorSpace, Source, SRGBColorSpace, type BufferGeometry, type Texture } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { materialUvAffine, type BitmapSample } from '../material/evaluateMaterialTextureGraph'
import type { MaterialImageChannel, MaterialTexturePortId } from '../material/materialGraph'
import { modelTextureImage } from './modelTextureImage'

const nativeChannel: Partial<Record<MaterialTexturePortId, MaterialImageChannel>> = { aoMap: 'r', roughnessMap: 'g', metalnessMap: 'b' }
const uvAttributes = ['uv', 'uv1', 'uv2', 'uv3']
interface Entry { texture: Texture; reservation: ResourceReservation }

/** Owns graph-created sampler clones and generated channel pixels for one
 * pose. Original decoded images and textures remain unchanged. Only entries
 * used by the latest successful sample stay resident. */
export class ModelGraphTextures {
  private readonly entries = new Map<string, Entry>()
  private readonly used = new Set<string>()
  private readonly staged = new Set<string>()

  constructor(private readonly sources: readonly Texture[]) {}

  /** Resolve one recipe against the owning model's immutable image table.
   * Color consumers use sRGB, scalar consumers sample undecoded bytes. */
  resolve(sample: BitmapSample, slot: MaterialTexturePortId): Texture {
    const source = this.sources[sample.image]
    if (!source) throw new Error('A Bitmap node refers to a missing embedded texture.')
    const role = sample.channel ? NoColorSpace : SRGBColorSpace
    const extract = sample.channel && sample.channel !== nativeChannel[slot] ? sample.channel : undefined
    const key = JSON.stringify([sample.image, sample.uv, role, extract])
    this.used.add(key)
    const existing = this.entries.get(key)
    if (existing) return existing.texture
    const image = extract ? modelTextureImage(source.image) : undefined
    const pixelCount = image ? image.width * image.height : 0
    if (extract && (!image || pixelCount > 4096 * 4096))
      throw new Error('Channel Extract requires a decoded image of at most 16 megapixels.')
    const reservation = editorResourceBudget.reserve('derived', 2048 + pixelCount * 12)
    if (!reservation) throw new Error('Material graph maps exceed the managed texture budget.')
    let texture: Texture | undefined
    try {
      texture = source.clone()
      texture.colorSpace = role
      if (extract && image) texture.source = new Source(extractChannelImage(image.image, image.width, image.height, extract))
      if (sample.uv) {
        const [a, b, tx, d, e, ty] = materialUvAffine(sample.uv)
        texture.channel = sample.uv.set
        texture.offset.set(tx, ty)
        texture.repeat.set(sample.uv.scaleU, sample.uv.scaleV)
        texture.rotation = MathUtils.degToRad(sample.uv.rotation)
        texture.center.set(0, 0)
        texture.matrix.set(a, b, tx, d, e, ty, 0, 0, 1)
        texture.matrixAutoUpdate = false
      }
      texture.userData.choronoGraphTexture = true
      texture.needsUpdate = true
      reservation.commit()
      this.entries.set(key, { texture, reservation })
      this.staged.add(key)
      return texture
    } catch (error) { texture?.dispose(); reservation.release(); throw error }
  }

  /** Publish this frame's working set or discard just its new allocations. */
  finishSample(committed: boolean): void {
    for (const [key, entry] of Array.from(this.entries))
      if (committed ? !this.used.has(key) : this.staged.has(key)) this.release(key, entry)
    this.used.clear()
    this.staged.clear()
  }

  /** Release pose-owned objects without disposing borrowed decoded images. */
  dispose(): void { for (const [key, entry] of Array.from(this.entries)) this.release(key, entry) }

  private release(key: string, entry: Entry): void {
    this.entries.delete(key)
    entry.texture.dispose()
    entry.reservation.release()
  }
}

/** Generate an opaque gray data image so any PBR slot can sample its fixed
 * channel. Input samples are decoded image bytes and receive no sRGB curve. */
function extractChannelImage(image: CanvasImageSource, width: number, height: number, channel: MaterialImageChannel) {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('Channel Extract could not read the image.')
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, width, height)
  const offset = 'rgba'.indexOf(channel)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const value = pixels.data[i + offset]
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value
    pixels.data[i + 3] = 255
  }
  context.putImageData(pixels, 0, 0)
  return canvas
}

/** Fail explicitly when a graph samples a UV set absent from this mesh. */
export function assertGraphTextureUv(texture: Texture | null, geometry: BufferGeometry): void {
  if (texture?.userData.choronoGraphTexture && !geometry.getAttribute(uvAttributes[texture.channel]))
    throw new Error(`Texture graph requires UV${texture.channel}, which this mesh does not have.`)
}

/** glTF packs roughness and metalness under one sampler and UV transform. */
export function assertGraphMetalRoughExport(metal: Texture | null, rough: Texture | null): void {
  if (!metal || !rough || !(metal.userData.choronoGraphTexture || rough.userData.choronoGraphTexture)) return
  if (metal.matrixAutoUpdate) metal.updateMatrix()
  if (rough.matrixAutoUpdate) rough.updateMatrix()
  if (metal.channel !== rough.channel || !metal.matrix.equals(rough.matrix) || metal.wrapS !== rough.wrapS
    || metal.wrapT !== rough.wrapT || metal.minFilter !== rough.minFilter || metal.magFilter !== rough.magFilter)
    throw new Error('GLB requires matching UV transforms and samplers for Roughness and Metallic Maps. Use the same UV Transform or bake the maps first.')
}
