import { rasterTextureFaceIds } from './rasterTextureFaceIds'
import type { TextureFaceIdDomain } from './textureFaceIds'
import type { UvPoint } from '../uv/modelUvChannels'
import type { TextureLayerMask, TextureMaskSource, TexturePaintMark } from './textureLayerSource'

export type TextureMaskCoverage = number | Float32Array

interface MaskRasterContext {
  width: number
  height: number
  resolution: UvPoint
  tile: number
  faceIds?: TextureFaceIdDomain
  anchor(source: Extract<TextureMaskSource, { kind: 'anchor' }>): TextureMaskCoverage
  paint(strokes: readonly TexturePaintMark[]): Float32Array
  charge(work: number): void
}

/** Evaluate a mask in raw coverage space. Fill is the backing of its own
 * grayscale paint, so erasing mask paint reveals that fill. Anchor planes
 * are borrowed as immutable inputs. Neither the layer's color nor its
 * stroke records are changed by coverage effects. */
export function rasterTextureMask(mask: TextureLayerMask, context: MaskRasterContext): TextureMaskCoverage {
  const { width, height, resolution } = context
  const { source } = mask
  let coverage: TextureMaskCoverage = source.kind === 'anchor' ? context.anchor(source)
    : source.kind === 'faceIds' ? rasterTextureFaceIds(source, context.faceIds, context.tile, width, height, context.charge)
      : source.value
  if (source.kind === 'paint' && source.strokes.length) {
    const painted = context.paint(source.strokes)
    const result = new Float32Array(width * height)
    context.charge(result.length)
    for (let i = 0; i < result.length; i++)
      result[i] = painted[4 * i] + source.value * (1 - painted[4 * i + 3])
    coverage = result
  }
  for (const effect of mask.effects) {
    if (effect.kind === 'blur') {
      if (typeof coverage !== 'number') {
        const horizontal = Math.min(width - 1, Math.round(effect.radius * width / resolution[0]))
        const vertical = Math.min(height - 1, Math.round(effect.radius * height / resolution[1]))
        if (horizontal) { context.charge(2 * coverage.length); coverage = blurCoverage(coverage, width, height, horizontal, false) }
        if (vertical) { context.charge(2 * coverage.length); coverage = blurCoverage(coverage, width, height, vertical, true) }
      }
      continue
    }
    const remap = effect.kind === 'invert' ? (value: number) => 1 - value
      : (value: number) => Math.max(0, Math.min(1, (value - effect.black) / (effect.white - effect.black))) ** (1 / effect.gamma)
    if (typeof coverage === 'number') coverage = remap(coverage)
    else { context.charge(coverage.length); coverage = coverage.map(remap) }
  }
  return coverage
}

/** One axis of a normalized box blur in preview texels. Clamp edge samples
 * within this tile. A sliding sum gives linear work independent of radius. */
function blurCoverage(source: Float32Array, width: number, height: number, radius: number, vertical: boolean): Float32Array {
  const length = vertical ? height : width, lines = vertical ? width : height
  const stride = vertical ? width : 1, lineStride = vertical ? 1 : width
  const window = 2 * radius + 1
  const result = new Float32Array(source.length)
  for (let row = 0; row < lines; row++) {
    const start = row * lineStride
    const read = (i: number) => source[start + Math.max(0, Math.min(length - 1, i)) * stride]
    let sum = 0
    for (let i = -radius; i <= radius; i++) sum += read(i)
    for (let i = 0; i < length; i++) {
      result[start + i * stride] = sum / window
      sum += read(i + radius + 1) - read(i - radius)
    }
  }
  return result
}

/** Read one uniform or nonuniform unit-interval coverage sample. */
export function textureMaskValue(value: TextureMaskCoverage, pixel: number): number {
  return typeof value === 'number' ? value : value[pixel]
}
