import type { MaterialColor } from '../material/materialColor'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { textureLayerType, type TextureLayer, type TextureStroke } from './textureLayerSource'
import { encodeTextureSample, reorientTextureNormal, textureImageSample, textureLayerSample, unitNormal } from './textureLayerSamples'
import { visitTextureStrokeDabs } from './textureStrokeDabs'
import { rasterTextureSurfaceStroke } from './rasterTextureSurfaceStroke'
import { BASE_UV_TILE } from '../uv/uvTiles'
import type { ImageTextureStroke } from './textureLayerSource'
import type { ScreenBounds } from './textureSurfaceProjection'

const MAX_RASTER_PIXELS = 512 * 512
const MAX_DAB_WORK = 80_000_000

export interface TextureRasterRequest {
  readonly port: MaterialTexturePortId
  readonly width: number
  readonly height: number
  readonly tile?: number
  /** Optional straight, top-left-origin RGBA8 source resampled by the caller. */
  readonly source?: Uint8ClampedArray
  readonly layers: readonly TextureLayer[]
}

/** Rasterize one admitted Texture Set channel into straight, top-left RGBA8.
 * Layers are evaluated bottom-to-top in linear premultiplied intermediates.
 * Only the selected tile is sampled and no source arrays are mutated. The
 * preview profile bounds both the scratch buffers and the total dab work. */
export function rasterTextureLayers({ port, width, height, tile = BASE_UV_TILE, source, layers }: TextureRasterRequest): Uint8ClampedArray<ArrayBuffer> {
  const pixels = width * height
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || pixels > MAX_RASTER_PIXELS
    || (source && source.length !== pixels * 4)) throw new Error('Invalid Texture Set preview dimensions.')
  const type = textureLayerType(port)
  const normal = type === 'texture-normal'
  const composite = new Float32Array(pixels * 4)
  const painted = new Float32Array(pixels * 4)
  const coverage = new Float32Array(pixels)
  const budget = { remaining: MAX_DAB_WORK }
  if (source) {
    for (let i = 0; i < source.length; i += 4) {
      const alpha = source[i + 3] / 255
      if (alpha) over(composite, i, textureImageSample(type, source[i], source[i + 1], source[i + 2]), alpha)
    }
  }
  for (const layer of layers) {
    if (layer.port !== port || !layer.enabled || !layer.opacity) continue
    if (layer.kind === 'fill') {
      const sample = textureLayerSample(type, layer.value)
      for (let i = 0; i < composite.length; i += 4) blendLayer(composite, i, sample, layer.opacity, normal)
    } else {
      if (!layer.strokes.length) continue
      painted.fill(0)
      for (const stroke of layer.strokes)
        applyTextureStroke(painted, width, height, tile, coverage, stroke, textureLayerSample(type, stroke.value), budget)
      for (let i = 0; i < painted.length; i += 4) {
        const alpha = painted[i + 3]
        if (alpha) blendLayer(composite, i, [painted[i] / alpha, painted[i + 1] / alpha, painted[i + 2] / alpha],
          alpha * layer.opacity, normal)
      }
    }
  }
  const result = new Uint8ClampedArray(composite.length)
  for (let i = 0; i < result.length; i += 4) {
    const a = composite[i + 3]
    if (!a) continue
    const r = composite[i] / a, g = composite[i + 1] / a, b = composite[i + 2] / a
    const sample = normal ? unitNormal(r, g, b) : [r, g, b]
    result[i] = encodeTextureSample(type, sample[0])
    result[i + 1] = encodeTextureSample(type, sample[1])
    result[i + 2] = encodeTextureSample(type, sample[2])
    result[i + 3] = a * 255
  }
  return result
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
 * applies to color and scalar layers via their source-over blend. */
function blendLayer(buffer: Float32Array, i: number, sample: MaterialColor, alpha: number, normal: boolean): void {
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
  over(buffer, i, sample, alpha)
}

/** Compose either projected surface coverage or a tile-local image stroke.
 * Apply opacity once and erase only within the selected paint layer. */
function applyTextureStroke(target: Float32Array, width: number, height: number, tile: number, coverage: Float32Array,
  stroke: TextureStroke, sample: MaterialColor, budget: { remaining: number }): void {
  if (!stroke.flow || !stroke.opacity) return
  const charge = (work: number) => {
    budget.remaining -= work
    if (budget.remaining < 0) throw new Error('Texture preview exceeded its brush evaluation budget.')
  }
  const bounds = stroke.projection === 'surface' ? rasterTextureSurfaceStroke(stroke, tile, width, height, coverage, charge)
    : tile === (stroke.tile ?? BASE_UV_TILE) ? rasterTextureImageStroke(stroke, width, height, coverage, charge) : undefined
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
