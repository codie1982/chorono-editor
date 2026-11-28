import type { MaterialColor } from '../material/materialColor'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { textureLayerType, type TextureAnchorStage, type TextureLayer, type TexturePaintMark } from './textureLayerSource'
import { encodeTextureSample, reorientTextureNormal, textureImageSample, textureLayerSample, unitNormal } from './textureLayerSamples'
import { visitTextureStrokeDabs } from './textureStrokeDabs'
import { rasterTextureUvTriangles } from './rasterTextureUvTriangles'
import { rasterTextureSurfaceStroke } from './rasterTextureSurfaceStroke'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { textureLayerChildren } from './textureLayerTree'
import { rasterTextureMask, textureMaskValue, type TextureMaskCoverage } from './rasterTextureMask'
import type { TextureFaceIdDomain } from './textureFaceIds'
import type { UvPoint } from '../uv/modelUvChannels'
import type { ImageTextureStroke } from './textureLayerSource'
import type { ScreenBounds } from './textureSurfaceProjection'

const MAX_RASTER_PIXELS = 512 * 512
const MAX_DAB_WORK = 80_000_000

export interface TextureRasterRequest {
  readonly port: MaterialTexturePortId
  readonly width: number
  readonly height: number
  readonly tile?: number
  /** Authored tile size, used by filters whose radius is specified in texels. */
  readonly resolution?: UvPoint
  /** Inspect this layer's processed mask instead of its material channel. */
  readonly maskLayerId?: string
  readonly faceIds?: TextureFaceIdDomain
  /** Optional straight, top-left-origin RGBA8 source resampled by the caller. */
  readonly source?: Uint8ClampedArray
  readonly layers: readonly TextureLayer[]
}

/** Rasterize one admitted Texture Set channel into straight, top-left RGBA8.
 * Layers are evaluated bottom-to-top in linear premultiplied intermediates.
 * Only the selected tile is sampled and no source arrays are mutated. The
 * preview profile bounds both the scratch buffers and the total dab work. */
export function rasterTextureLayers({ port, width, height, tile = BASE_UV_TILE,
  resolution = [width, height], maskLayerId, faceIds, source, layers }: TextureRasterRequest): Uint8ClampedArray<ArrayBuffer> {
  const pixels = width * height
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || pixels > MAX_RASTER_PIXELS
    || (source && source.length !== pixels * 4)) throw new Error('Invalid Texture Set preview dimensions.')
  const type = textureLayerType(port)
  const composite = new Float32Array(pixels * 4)
  if (source) {
    for (let i = 0; i < source.length; i += 4) {
      const alpha = source[i + 3] / 255
      if (alpha) over(composite, i, textureImageSample(type, source[i], source[i + 1], source[i + 2]), alpha)
    }
  }
  const mask = compositeTextureStack(composite, { port, width, height, tile, resolution, maskLayerId, faceIds, layers })
  const result = new Uint8ClampedArray(composite.length)
  if (maskLayerId) {
    for (let i = 0; i < pixels; i++) {
      const value = textureMaskValue(mask ?? 0, i) * 255
      result.set([value, value, value, 255], i * 4)
    }
    return result
  }
  for (let i = 0; i < result.length; i += 4) {
    const a = composite[i + 3]
    if (!a) continue
    const r = composite[i] / a, g = composite[i + 1] / a, b = composite[i + 2] / a
    const sample = type === 'texture-normal' ? unitNormal(r, g, b) : [r, g, b]
    result[i] = encodeTextureSample(type, sample[0])
    result[i + 1] = encodeTextureSample(type, sample[1])
    result[i + 2] = encodeTextureSample(type, sample[2])
    result[i + 3] = a * 255
  }
  return result
}

type StackRaster = Required<Omit<TextureRasterRequest, 'source' | 'maskLayerId' | 'faceIds'>> & Pick<TextureRasterRequest, 'maskLayerId' | 'faceIds'>

/** Evaluate a single port tree using the same linear accumulator for
 * previews, model sampling and GLB pixels. Only referenced coverage planes
 * survive a layer step. Other raster scratch is shared across siblings. */
function compositeTextureStack(target: Float32Array, { port, width, height, tile, resolution, maskLayerId, faceIds, layers }: StackRaster): TextureMaskCoverage | undefined {
  const pixels = width * height
  const type = textureLayerType(port), normal = type === 'texture-normal'
  const selected = layers.filter(layer => layer.port === port)
  const children = textureLayerChildren(selected)
  const references = new Map<string, Set<TextureAnchorStage>>()
  const anchors = new Map<string, Partial<Record<TextureAnchorStage, Float32Array>>>()
  for (const layer of selected) {
    const source = layer.mask?.source
    if (source?.kind === 'anchor') {
      const stages = references.get(source.layerId) ?? new Set<TextureAnchorStage>()
      stages.add(source.stage)
      references.set(source.layerId, stages)
    }
  }
  const painted = new Float32Array(target.length), coverage = new Float32Array(pixels)
  let remaining = MAX_DAB_WORK
  const charge = (work: number) => {
    remaining -= work
    if (remaining < 0) throw new Error('Texture preview exceeded its brush evaluation budget.')
  }
  const paint = (strokes: readonly TexturePaintMark[], sampleType = type) => {
    painted.fill(0)
    for (const stroke of strokes) applyTextureStroke(painted, width, height, tile,
      coverage, stroke, textureLayerSample(sampleType, stroke.value), charge)
    return painted
  }
  const resolveMask = (layer: TextureLayer) => layer.mask ? rasterTextureMask(layer.mask, {
    width, height, resolution, tile, faceIds, charge,
    anchor: ({ layerId, stage }) => anchors.get(layerId)?.[stage] ?? 0,
    paint: strokes => paint(strokes, 'texture-scalar'),
  }) : 1
  let inspected: TextureMaskCoverage | undefined
  const evaluate = (buffer: Float32Array, parentId?: string, groupCoverage?: Float32Array) => {
    for (const layer of children.get(parentId) ?? []) {
      if (!layer.enabled) continue
      const mode = layer.kind === 'group' ? layer.mode : undefined
      const output = mode === 'pass-through' ? buffer.slice() : mode === 'isolated' ? new Float32Array(buffer.length) : undefined
      const groupAlpha = mode === 'pass-through' ? new Float32Array(pixels) : undefined
      if (output) evaluate(output, layer.id, groupAlpha)
      const mask = resolveMask(layer)
      if (maskLayerId === layer.id) inspected = mask
      const stages = references.get(layer.id)
      const before = stages?.has('source') ? new Float32Array(pixels) : undefined
      const after = stages?.has('result') ? new Float32Array(pixels) : undefined
      const fill = layer.kind === 'fill' ? textureLayerSample(type, layer.value) : undefined
      const sample = layer.kind === 'paint' ? paint(layer.strokes) : output
      charge(pixels)
      for (let p = 0, i = 0; p < pixels; p++, i += 4) {
        const alpha = groupAlpha ? groupAlpha[p] : fill ? 1 : sample![i + 3]
        const factor = layer.opacity * textureMaskValue(mask, p)
        const weight = alpha * factor
        if (before) before[p] = alpha
        if (after) after[p] = weight
        if (groupCoverage) groupCoverage[p] += (1 - groupCoverage[p]) * weight
        if (!weight) continue
        if (mode === 'pass-through') {
          // Mix the backdrop and the children's result once, in premultiplied
          // space. Each child could see and blend with the original backdrop.
          for (let j = 0; j < 4; j++) buffer[i + j] += (sample![i + j] - buffer[i + j]) * factor
        } else {
          const color = fill ?? [sample![i] / alpha, sample![i + 1] / alpha, sample![i + 2] / alpha]
          blendLayer(buffer, i, color, weight, normal, layer.blend === 'multiply')
        }
      }
      if (stages) anchors.set(layer.id, { source: before, result: after })
    }
  }
  evaluate(target)
  if (maskLayerId && inspected === undefined) {
    const layer = selected.find(entry => entry.id === maskLayerId)
    if (layer?.mask) inspected = resolveMask(layer)
  }
  return inspected
}

/** Source-over from one straight sample onto a premultiplied pixel. */
function over(buffer: Float32Array, i: number, sample: MaterialColor, alpha: number): void {
  const remaining = 1 - alpha
  buffer[i] = alpha * sample[0] + buffer[i] * remaining
  buffer[i + 1] = alpha * sample[1] + buffer[i + 1] * remaining
  buffer[i + 2] = alpha * sample[2] + buffer[i + 2] * remaining
  buffer[i + 3] = alpha + buffer[i + 3] * remaining
}

/** Use RNM only where both normals cover the texel. Outside the base's
 * coverage the source contributes its own normal. The same alpha rule
 * applies to color and scalar layers. Multiply uses the corresponding
 * backdrop component only on the intersection of both coverages. */
function blendLayer(buffer: Float32Array, i: number, sample: MaterialColor, alpha: number, normal: boolean, multiply: boolean): void {
  const baseAlpha = buffer[i + 3]
  if (normal) {
    const detail = unitNormal(...sample)
    if (baseAlpha) {
      const base = unitNormal(buffer[i] / baseAlpha, buffer[i + 1] / baseAlpha, buffer[i + 2] / baseAlpha)
      const combined = reorientTextureNormal(base, detail)
      const outside = 1 - baseAlpha
      sample = [combined[0] * baseAlpha + detail[0] * outside,
        combined[1] * baseAlpha + detail[1] * outside, combined[2] * baseAlpha + detail[2] * outside]
    } else sample = detail
  }
  if (multiply && baseAlpha) {
    const outside = 1 - baseAlpha
    sample = [sample[0] * (outside + buffer[i]), sample[1] * (outside + buffer[i + 1]), sample[2] * (outside + buffer[i + 2])]
  }
  over(buffer, i, sample, alpha)
}

/** Compose either projected surface coverage or a tile-local image stroke.
 * Polygon fills use the union of captured texels. Apply opacity once,
 * with erase confined to the selected paint layer. */
function applyTextureStroke(target: Float32Array, width: number, height: number, tile: number, coverage: Float32Array,
  stroke: TexturePaintMark, sample: MaterialColor, charge: (work: number) => void): void {
  if (!stroke.opacity || (stroke.projection !== 'polygon-fill' && !stroke.flow)) return
  let bounds: ScreenBounds | undefined
  if (stroke.projection === 'polygon-fill') {
    if (stroke.tiles.includes(tile)) bounds = rasterTextureUvTriangles(stroke.triangles, tile, width, height, coverage, charge)
  } else if (stroke.projection === 'surface') {
    bounds = rasterTextureSurfaceStroke(stroke, tile, width, height, coverage, charge)
  } else if (tile === (stroke.tile ?? BASE_UV_TILE)) {
    bounds = rasterTextureImageStroke(stroke, width, height, coverage, charge)
  }
  if (!bounds) return
  const [minX, minY, maxX, maxY] = bounds
  charge((maxX - minX + 1) * (maxY - minY + 1))
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const i = y * width + x
    const alpha = coverage[i] * stroke.opacity
    coverage[i] = 0
    if (!alpha) continue
    if (stroke.operation === 'erase') {
      for (let j = 0; j < 4; j++) target[i * 4 + j] *= 1 - alpha
    } else over(target, i * 4, sample, alpha)
  }
}

/** Rasterize an image-space ellipse at preview scale from source texel size. */
function rasterTextureImageStroke(stroke: ImageTextureStroke, width: number, height: number, coverage: Float32Array,
  charge: (work: number) => void): ScreenBounds | undefined {
  const radiusX = Math.max(.75, stroke.diameter / 2 * width / stroke.resolution[0])
  const radiusY = Math.max(.75, stroke.diameter / 2 * height / stroke.resolution[1])
  let minX = width, minY = height, maxX = -1, maxY = -1
  visitTextureStrokeDabs(stroke, ([u, v, pressure]) => {
    charge(1)
    if (!pressure) return
    const cx = u * width - .5, cy = (1 - v) * height - .5
    const left = Math.max(0, Math.ceil(cx - radiusX)), right = Math.min(width - 1, Math.floor(cx + radiusX))
    const top = Math.max(0, Math.ceil(cy - radiusY)), bottom = Math.min(height - 1, Math.floor(cy + radiusY))
    charge((right - left + 1) * (bottom - top + 1))
    minX = Math.min(minX, left); minY = Math.min(minY, top); maxX = Math.max(maxX, right); maxY = Math.max(maxY, bottom)
    for (let y = top; y <= bottom; y++) {
      const dy = ((y - cy) / radiusY) ** 2
      for (let x = left; x <= right; x++) {
        const squared = ((x - cx) / radiusX) ** 2 + dy
        if (squared > 1) continue
        const strength = squared <= stroke.hardness ** 2 ? 1 : (1 - Math.sqrt(squared)) / (1 - stroke.hardness)
        const i = y * width + x
        coverage[i] += (1 - coverage[i]) * strength * stroke.flow * pressure
      }
    }
  })
  return maxX >= minX && maxY >= minY ? [minX, minY, maxX, maxY] : undefined
}
