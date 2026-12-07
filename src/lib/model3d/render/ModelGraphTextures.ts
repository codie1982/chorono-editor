import { LinearFilter, LinearMipmapLinearFilter, MathUtils, NoColorSpace, RepeatWrapping, Source, SRGBColorSpace, Texture, type BufferGeometry } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { isMaterialTextureSample, materialUvAffine, type MaterialPatternSample, type BlendTextureSample, type MaskTextureSample, type MaterialTextureInput, type MaterialTextureSample } from '../material/evaluateMaterialTextureGraph'
import { applyMaterialImageMask, blendMaterialImagePixels, fillMaterialImageChannel, type LinearMaterialRgba, type MaterialImageOperation } from '../material/materialImageBlend'
import type { MaterialImageChannel, MaterialTexturePortId, MaterialUvTransform } from '../material/materialGraph'
import { MATERIAL_PATTERN_SIZE, rasterizeMaterialPattern } from '../material/materialPattern'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'
import { usesTextureFaceIds } from '../texture/textureFaceIds'
import { drawTextureStackAtlas } from '../texture/drawTextureStackAtlas'
import { fitTexturePreview, MAX_TEXTURE_PREVIEW_EDGE, textureStackAtlasLayout } from '../texture/textureStackAtlas'
import { textureLayerType } from '../texture/textureLayerSource'
import { modelTextureInputImage } from '../texture/modelTextureSets'
import { activeMeshBakeRecords, type ModelTextureStackBinding } from '../texture/modelTextureStackBinding'
import type { ModelReprojectedImage } from './modelReprojectionBinding'
import { modelTextureImage } from './modelTextureImage'
import { attachSparseTexturePages } from './modelSparseTexturePages'
import type { ModelUvTexturePreview } from '../inspection/types'

const nativeChannel: Partial<Record<MaterialTexturePortId, MaterialImageChannel>> = { aoMap: 'r', roughnessMap: 'g', metalnessMap: 'b' }

interface Entry { texture: Texture; reservation: ResourceReservation }

/** Owns graph-created sampler clones and generated channel pixels for one
 * pose. Original decoded images and textures remain unchanged. Only entries
 * used by the latest successful sample stay resident. */
export class ModelGraphTextures {
  private readonly entries = new Map<string, Entry>()
  private readonly used = new Set<string>()
  private readonly staged = new Set<string>()
  private readonly sampled = new Map<ModelTextureStackBinding | undefined, WeakMap<MaterialTextureSample, Map<string, Texture>>>()
  private readonly stackSources = new WeakMap<object, number>()
  private readonly previewRevisions = new WeakMap<Texture, number>()
  private nextStackId = 0

  constructor(private readonly sources: readonly Texture[]) {}

  /** Resolve one recipe against the owning model's immutable image table.
   * Color consumers use sRGB, scalar consumers sample undecoded bytes.
   * CPU graph operands and stock cutout shadow maps require affine sampling. */
  resolve(sample: MaterialTextureSample, slot: MaterialTexturePortId, stack?: ModelTextureStackBinding, allowSparsePages = true): Texture {
    const sparse = allowSparsePages && stack?.sampling === 'sparse-pages' && 'layerStack' in sample
    const key = sparse ? `paged:${slot}` : slot
    const scope = this.sampled.get(stack) ?? new WeakMap<MaterialTextureSample, Map<string, Texture>>()
    this.sampled.set(stack, scope)
    const bySlot = scope.get(sample) ?? new Map<string, Texture>()
    const existing = bySlot.get(key)
    if (existing) return existing
    const texture = this.resolveRecipe(sample, slot, stack, sparse)
    bySlot.set(key, texture)
    scope.set(sample, bySlot)
    return texture
  }

  /** Sample the published tile directly in its destination UV channel.
   * The original source stack remains independently editable. */
  resolveReprojectedMap({ image, record, uvSet }: ModelReprojectedImage): Texture {
    const key = JSON.stringify(['reprojection', this.stackId(image), uvSet, record.port, record.mip?.level])
    return this.acquire(key, undefined, record.size[0] * record.size[1] * 4, texture => {
      texture.source = new Source(image)
      texture.channel = uvSet
      texture.flipY = false
      texture.colorSpace = record.port === 'map' ? SRGBColorSpace : NoColorSpace
      texture.generateMipmaps = record.mip !== undefined
      texture.minFilter = record.mip ? LinearMipmapLinearFilter : LinearFilter
      texture.userData.choronoLayerStack = true
      if (record.port === 'normalMap') texture.userData.choronoNormalBake = true
      texture.userData.choronoGraphBake = record.mip
        ? `Texture UV reprojection · mip ${record.mip.level} · ${record.mip.requiredBorder} px padding`
        : 'Texture UV reprojection'
    })
  }

  /** Borrow a live color canvas when it fits the existing preview bounds.
   * Oversized input is resampled into owned staging pixels. Keep one sampler
   * per live image and UV set, refreshing its upload on revision changes. */
  resolveUvTexturePreview({ image, revision }: ModelUvTexturePreview, uvSet: number): Texture {
    const { width, height } = image
    const [previewWidth, previewHeight] = fitTexturePreview([width, height])
    const resized = previewWidth !== width || previewHeight !== height
    const key = JSON.stringify(['uvTexturePreview', this.stackId(image), uvSet, width, height])
    const bytes = previewWidth * previewHeight * 4 * (resized ? 2 : 1)
    const texture = this.acquire(key, undefined, bytes, result => {
      result.source = new Source(resized ? imageCanvas(previewWidth, previewHeight).canvas : image)
      result.channel = uvSet
      result.flipY = false
      result.colorSpace = SRGBColorSpace
      result.generateMipmaps = false
      result.minFilter = LinearFilter
    })
    if (this.previewRevisions.get(texture) !== revision) {
      if (resized) {
        const canvas = texture.image as HTMLCanvasElement | OffscreenCanvas
        const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
        context.clearRect(0, 0, previewWidth, previewHeight)
        context.drawImage(image, 0, 0, previewWidth, previewHeight)
      }
      this.previewRevisions.set(texture, revision)
      texture.needsUpdate = true
    }
    return texture
  }

  /** Borrow the sampled image in an assignment-local sampler. Keep the
   * image encoding, transform and wrap while changing only its UV attribute. */
  remapUv(texture: Texture, set: number): Texture {
    if (texture.channel === set) return texture
    return this.acquire(JSON.stringify(['binding', texture.id, set]), texture, 0, result => {
      result.channel = set
    })
  }

  private resolveRecipe(sample: MaterialTextureSample, slot: MaterialTexturePortId, stack: ModelTextureStackBinding | undefined, sparse: boolean): Texture {
    if ('operation' in sample) return sample.operation === 'mask' ? this.resolveMask(sample, stack) : this.resolveBlend(sample, stack)
    if ('pattern' in sample) return this.resolvePattern(sample)
    if ('layerStack' in sample) {
      if (!stack) throw new Error('Layer Stack Output needs a Texture Set on this material assignment.')
      return this.resolveLayerStack(stack, sample.layerStack, sparse)
    }
    const source = this.sources[sample.image]
    if (!source) throw new Error('A Bitmap node refers to a missing embedded texture.')
    const role = sample.channel || sample.normal ? NoColorSpace : SRGBColorSpace
    const extract = sample.channel && sample.channel !== nativeChannel[slot] ? sample.channel : undefined
    const key = JSON.stringify([sample.image, sample.uv, role, extract])
    const image = extract ? modelTextureImage(source.image) : undefined
    const pixelCount = image ? image.width * image.height : 0
    if (extract && (!image || pixelCount > 4096 * 4096))
      throw new Error('Channel Extract requires a decoded image of at most 16 megapixels.')
    return this.acquire(key, source, pixelCount * 12, texture => {
      texture.colorSpace = role
      if (extract && image) {
        texture.source = new Source(extractChannelImage(image.image, image.width, image.height, extract))
        texture.userData.choronoGraphBake = 'Channel Extract'
      }
      if (sample.uv) configureUv(texture, sample.uv)
    })
  }

  /** Bake one procedural tile using a repeat sampler and the selected UV set.
   * The same pixels and sampling metadata are consumed by the GLB exporter. */
  private resolvePattern(sample: MaterialPatternSample): Texture {
    const size = MATERIAL_PATTERN_SIZE
    return this.acquire(JSON.stringify(sample), undefined, size * size * 12, texture => {
      const { canvas, context } = imageCanvas(size, size)
      const pixels = context.createImageData(size, size)
      rasterizeMaterialPattern(sample, pixels.data, size, size)
      context.putImageData(pixels, 0, 0)
      texture.source = new Source(canvas)
      texture.userData.choronoGraphBake = sample.pattern === 'checker' ? 'Checker' : 'Noise'
      texture.flipY = false
      texture.wrapS = texture.wrapT = RepeatWrapping
      texture.colorSpace = sample.pattern === 'noise' && sample.scalar ? NoColorSpace : SRGBColorSpace
      if (sample.uv) configureUv(texture, sample.uv)
    })
  }

  /** Bake the current channel into a pose-owned sampler. Ordered immutable
   * layer snapshots isolate edits to this port. UV layout, face coverage
   * and borrowed image revisions also invalidate the generated pixels. */
  private resolveLayerStack(stack: ModelTextureStackBinding, port: MaterialTexturePortId, sparse: boolean): Texture {
    const layers = (stack.set.layers ?? []).filter(layer => layer.port === port)
    const faces = usesTextureFaceIds(layers) && stack.faces ? [stack.faces.key, stack.faces.topology] : undefined
    const image = this.stackImageKey(stack, modelTextureInputImage(stack.set, port))
    const bakes = activeMeshBakeRecords(stack, port)
    const bakeImages = bakes?.map(record => [record.tile, this.stackImageKey(stack, record.assetId)])
    const bake = bakes?.[0]
    const fullBake = stack.sampling === 'atlas' && stack.requireImage && bake && bakes.length === 1
      && bake.tile === BASE_UV_TILE && Object.keys(stack.tiles).length === 1 && Math.max(...bake.size) > MAX_TEXTURE_PREVIEW_EDGE
      && layers.every(layer => !layer.enabled) ? stack.image(bake.assetId) : undefined
    const key = JSON.stringify(['layerStack', stack.set.id, port, stack.uvSet, stack.tiles, sparse, !!fullBake,
      layers.map(layer => this.stackId(layer)), faces, image, bakeImages])
    const existing = this.entries.get(key)
    if (existing) { this.used.add(key); return existing.texture }
    const layout = textureStackAtlasLayout(stack.tiles, undefined, undefined, sparse)
    const bytes = fullBake ? 0 : layout.width * layout.height * 12 + (layout.pages?.indices.byteLength ?? 0) * 2
    return this.acquire(key, undefined, bytes, texture => {
      texture.source = new Source(fullBake ?? drawTextureStackAtlas(stack, port, layout))
      attachSparseTexturePages(texture, layout)
      texture.channel = stack.uvSet
      texture.offset.set(...layout.offset)
      texture.repeat.set(...layout.scale)
      texture.flipY = false
      texture.colorSpace = textureLayerType(port) === 'texture-color' ? SRGBColorSpace : NoColorSpace
      texture.generateMipmaps = false
      texture.minFilter = LinearFilter
      texture.userData.choronoLayerStack = true
      if (bakeImages?.length && port === 'normalMap') texture.userData.choronoNormalBake = true
      texture.userData.choronoGraphBake = bakeImages?.length
        ? port === 'aoMap' ? 'Cage ambient occlusion bake' : 'Cage normal bake · MikkTSpace'
        : layout.pages ? 'Layer Stack Output · sparse UDIM pages'
          : layout.tiles.length > 1 ? 'Layer Stack Output · UDIM atlas' : 'Layer Stack Output'
    })
  }

  /** Index the asset link and actual decoded element without retaining it.
   * A live canvas can change pixels while its object identity stays stable. */
  private stackImageKey(stack: ModelTextureStackBinding, assetId?: string) {
    if (!assetId) return undefined
    const image = stack.image(assetId)
    return [assetId, image && this.stackId(image), stack.image.revision?.(assetId)]
  }

  /** Distinguish edits, undo snapshots and relinked media without serializing strokes. */
  private stackId(source: object): number {
    let id = this.stackSources.get(source)
    if (id === undefined) { id = this.nextStackId++; this.stackSources.set(source, id) }
    return id
  }

  /** Bake coverage into color alpha using the same red scalar layout as AO.
   * Procedural coverage can be resampled to the color image resolution within the same sampling space. */
  private resolveMask(sample: MaskTextureSample, stack?: ModelTextureStackBinding): Texture {
    const color = this.resolve(sample.color, 'map', stack, false)
    const mask = this.resolve(sample.coverage, 'aoMap', stack, false)
    const { first, second, dimensions, count } = alignedImages(color, mask, 'pattern' in sample.coverage)
    return this.acquire(JSON.stringify(['mask', color.id, mask.id]), color, count * 16, texture => {
      const { width, height } = dimensions
      const { canvas, context } = imageCanvas(width, height)
      context.drawImage(first!.image, 0, 0)
      const pixels = context.getImageData(0, 0, width, height)
      context.clearRect(0, 0, width, height)
      context.drawImage(second!.image, 0, 0, width, height)
      applyMaterialImageMask(pixels.data, context.getImageData(0, 0, width, height).data)
      context.putImageData(pixels, 0, 0)
      texture.source = new Source(canvas)
      texture.userData.choronoLayerStack = !!(color.userData.choronoLayerStack || mask.userData.choronoLayerStack)
      texture.userData.choronoGraphBake = 'pattern' in sample.coverage ? 'Noise → Mask' : 'Mask'
      texture.colorSpace = SRGBColorSpace
    })
  }

  /** Evaluate an image blend once per source/parameter combination. Both image
   * inputs must share dimensions and sampling space for an exact texel pairing. */
  private resolveBlend(sample: BlendTextureSample, stack?: ModelTextureStackBinding): Texture {
    const input = (value: MaterialTextureInput) => isMaterialTextureSample(value) ? this.resolve(value, 'map', stack, false) : value
    const a = input(sample.first), b = input(sample.second)
    const template = a instanceof Texture ? a : b instanceof Texture ? b : undefined
    const { first, second, dimensions, count } = alignedImages(a instanceof Texture ? a : undefined, b instanceof Texture ? b : undefined)
    const key = JSON.stringify([sample.operation, sample.amount, a instanceof Texture ? a.id : a, b instanceof Texture ? b.id : b])
    return this.acquire(key, template!, count * 16, texture => {
      texture.source = new Source(blendImages(first?.image ?? a as LinearMaterialRgba, second?.image ?? b as LinearMaterialRgba,
        dimensions.width, dimensions.height, sample.amount, sample.operation))
      texture.userData.choronoLayerStack = !!(a instanceof Texture && a.userData.choronoLayerStack || b instanceof Texture && b.userData.choronoLayerStack)
      texture.userData.choronoGraphBake = sample.operation === 'mix' ? 'Mix Color' : 'Composite Color'
      texture.colorSpace = SRGBColorSpace
    })
  }

  /** Reuse current native samples; reserve memory before decoding or baking. */
  private acquire(key: string, source: Texture | undefined, bytes: number, prepare: (texture: Texture) => void): Texture {
    this.used.add(key)
    const existing = this.entries.get(key)
    if (existing) return existing.texture
    const reservation = editorResourceBudget.reserve('derived', 2048 + bytes)
    if (!reservation) throw new Error('Material graph maps exceed the managed texture budget.')
    let texture: Texture | undefined
    try {
      texture = source?.clone() ?? new Texture()
      prepare(texture)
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
    this.sampled.clear()
  }

  /** Release pose-owned objects without disposing borrowed decoded images. */
  dispose(): void { for (const [key, entry] of Array.from(this.entries)) this.release(key, entry) }

  private release(key: string, entry: Entry): void {
    this.entries.delete(key)
    entry.texture.dispose()
    entry.reservation.release()
  }
}

/** Install the glTF affine UV transform and its decomposed export fields. */
function configureUv(texture: Texture, uv: MaterialUvTransform): void {
  const [a, b, tx, d, e, ty] = materialUvAffine(uv)
  texture.channel = uv.set
  texture.offset.set(tx, ty)
  texture.repeat.set(uv.scaleU, uv.scaleV)
  texture.rotation = MathUtils.degToRad(uv.rotation)
  texture.center.set(0, 0)
  texture.matrix.set(a, b, tx, d, e, ty, 0, 0, 1)
  texture.matrixAutoUpdate = false
}

/** Generate an opaque gray data image so any PBR slot can sample its fixed
 * channel. Input samples are decoded image bytes and receive no sRGB curve. */
function extractChannelImage(image: CanvasImageSource, width: number, height: number, channel: MaterialImageChannel) {
  const { canvas, context } = imageCanvas(width, height)
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, width, height)
  fillMaterialImageChannel(pixels.data, 'rgba'.indexOf(channel))
  context.putImageData(pixels, 0, 0)
  return canvas
}

/** A short-lived pixel workspace whose result becomes the generated texture. */
function imageCanvas(width: number, height: number) {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('The material graph could not read the image.')
  return { canvas, context }
}

/** Bake two aligned input images or uniform linear colors to sRGB RGBA8. */
function blendImages(a: CanvasImageSource | LinearMaterialRgba, b: CanvasImageSource | LinearMaterialRgba,
  width: number, height: number, amount: number, operation: MaterialImageOperation) {
  const { canvas, context } = imageCanvas(width, height)
  const pixels = (input: CanvasImageSource | LinearMaterialRgba) => {
    if (Array.isArray(input)) return input as LinearMaterialRgba
    context.clearRect(0, 0, width, height)
    context.drawImage(input as CanvasImageSource, 0, 0)
    return context.getImageData(0, 0, width, height).data
  }
  const out = context.createImageData(width, height)
  blendMaterialImagePixels(out.data, pixels(a), pixels(b), amount, operation)
  context.putImageData(out, 0, 0)
  return canvas
}

/** Validate aligned image operations before allocating their pixel buffers. */
function alignedImages(a: Texture | undefined, b: Texture | undefined, resizeCoverage = false) {
  const first = modelTextureImage(a?.image), second = modelTextureImage(b?.image)
  const dimensions = first ?? second
  if (!dimensions || a && !first || b && !second) throw new Error('Texture operations require decoded images.')
  if (a && b && (!sameModelTextureSampling(a, b) || !resizeCoverage && (first!.width !== second!.width || first!.height !== second!.height)))
    throw new Error('Connect textures with the same dimensions, UV mapping and sampler for this operation.')
  const count = dimensions.width * dimensions.height
  if (count > 4096 * 1024) throw new Error('Texture operations support up to four megapixels per input.')
  return { first, second, dimensions, count }
}

/** Fail explicitly when a graph samples a UV set absent from this mesh. */
export function assertGraphTextureUv(texture: Texture | null, geometry: BufferGeometry): void {
  if (texture?.userData.choronoGraphTexture && !geometry.getAttribute(MODEL_UV_ATTRIBUTES[texture.channel]))
    throw new Error(`Texture graph requires UV${texture.channel}, which this mesh does not have.`)
}

/** Compare UV set, transform, orientation and sampler independently of pixels. Auto-updated matrices are refreshed in place. */
export function sameModelTextureSampling(a: Texture, b: Texture): boolean {
  if (a.matrixAutoUpdate) a.updateMatrix()
  if (b.matrixAutoUpdate) b.updateMatrix()
  return a.channel === b.channel && a.matrix.equals(b.matrix) && a.wrapS === b.wrapS && a.wrapT === b.wrapT
    && a.minFilter === b.minFilter && a.magFilter === b.magFilter && a.flipY === b.flipY
}
