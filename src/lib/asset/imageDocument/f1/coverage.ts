import type { Vec2 } from '../../../geometry/CoordinateSystem'
import type { Matrix2D } from '../../../geometry/Matrix2D'
import { gaussianBlur } from './sampling'

/** Document-sized scalar coverage at native pixel centers, with no color transfer.
 * Values are borrowed read-only by the math below. Returned planes own their data. */
export interface ImageCoverage {
  readonly width: number
  readonly height: number
  readonly values: Float32Array
}

export type ImageCoverageMode = 'replace' | 'add' | 'subtract' | 'intersect'
export interface ImageCoverageBounds { x: number; y: number; width: number; height: number }
type CoverageShape =
  | { kind: 'rect' | 'ellipse'; start: Vec2; end: Vec2 }
  | { kind: 'rings'; rings: readonly (readonly Vec2[])[] }

/** Allocate a scalar plane for already validated document dimensions. */
export function imageCoverage(width: number, height: number, value = 0): ImageCoverage {
  return { width, height, values: new Float32Array(width * height).fill(value) }
}

/** Tight integer bounds of strictly positive coverage. An active empty plane
 * remains distinct from a missing selection, which permits painting everywhere. */
export function imageCoverageBounds(coverage: ImageCoverage): ImageCoverageBounds {
  const { width, height, values } = coverage
  let left = width, top = height, right = 0, bottom = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (values[y * width + x] > 0) {
    left = Math.min(left, x); top = Math.min(top, y)
    right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1)
  }
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : { x: 0, y: 0, width: 0, height: 0 }
}

/** Rasterize a document-space shape at 16 fixed subpixel centers, or one pixel
 * center for sprites. Sorted scanline intersections implement even-odd rings
 * including holes and self-crossings. Horizontal edges own no intersections. */
export function rasterImageCoverage(width: number, height: number, shape: CoverageShape, pixelExact = false): ImageCoverage {
  const result = imageCoverage(width, height)
  const count = pixelExact ? 1 : 4, sampleWeight = 1 / (count * count)
  for (let row = 0; row < height * count; row++) {
    const y = (row + .5) / count
    const rowOffset = Math.floor(row / count) * width
    const spans = scanline(shape, y)
    for (let i = 0; i + 1 < spans.length; i += 2) {
      const start = Math.max(0, Math.ceil(spans[i] * count - .5))
      const end = Math.min(width * count, Math.ceil(spans[i + 1] * count - .5))
      for (let sample = start; sample < end;) {
        const column = Math.floor(sample / count)
        const next = Math.min(end, (column + 1) * count)
        result.values[rowOffset + column] += (next - sample) * sampleWeight
        sample = next
      }
    }
  }
  return result
}

/** Pairwise edges use a half-open Y test so shared vertices count once. */
function scanline(shape: CoverageShape, y: number): number[] {
  if (shape.kind === 'rings') {
    const intersections: number[] = []
    for (const ring of shape.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i]
      if ((a.y > y) !== (b.y > y)) intersections.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y))
    }
    return intersections.sort((a, b) => a - b)
  }
  const x1 = Math.min(shape.start.x, shape.end.x), x2 = Math.max(shape.start.x, shape.end.x)
  const y1 = Math.min(shape.start.y, shape.end.y), y2 = Math.max(shape.start.y, shape.end.y)
  if (x1 === x2 || y < y1 || y >= y2) return []
  if (shape.kind === 'rect') return [x1, x2]
  const normalizedY = (2 * y - y1 - y2) / (y2 - y1)
  const radiusX = (x2 - x1) / 2 * Math.sqrt(Math.max(0, 1 - normalizedY * normalizedY))
  const centerX = (x1 + x2) / 2
  return [centerX - radiusX, centerX + radiusX]
}

/** Combine two planes with V2 coverage semantics. A missing prior selection
 * has zero coverage as the first operand. Both input planes stay immutable. */
export function combineImageCoverage(previous: ImageCoverage | null, next: ImageCoverage, mode: ImageCoverageMode): ImageCoverage {
  if (mode === 'replace') return next
  if (previous && (previous.width !== next.width || previous.height !== next.height)) throw new Error('Selection dimensions differ.')
  const result = imageCoverage(next.width, next.height)
  for (let i = 0; i < result.values.length; i++) {
    const a = previous?.values[i] ?? 0, b = next.values[i]
    result.values[i] = mode === 'add' ? Math.max(a, b) : mode === 'subtract' ? a * (1 - b) : Math.min(a, b)
  }
  return result
}

/** Invert explicit coverage from a frozen plane without mutating it. */
export function invertImageCoverage(source: ImageCoverage): ImageCoverage {
  return { ...source, values: source.values.map(value => 1 - value) }
}

/** Feather scalar coverage at native resolution with a transparent boundary. */
export function featherImageCoverage(source: ImageCoverage, sigma: number): ImageCoverage {
  if (!Number.isFinite(sigma) || sigma < 0 || sigma > 128) throw new Error('Enter a feather sigma from 0 to 128 px.')
  return { ...source, values: gaussianBlur(source.values, source.width, source.height, 1, sigma, 'transparent') }
}

/** Bilinear scalar sampling with transparent outside and pixel centers at
 * i+.5. Sampling coordinates are expressed on the plane's document grid. */
export function sampleImageCoverage(source: ImageCoverage, x: number, y: number): number {
  const left = Math.floor(x - .5), top = Math.floor(y - .5)
  const fx = x - .5 - left, fy = y - .5 - top
  const { width, height, values } = source
  const read = (column: number, row: number) => column < 0 || row < 0 || column >= width || row >= height ? 0 : values[row * width + column]
  return (1 - fy) * ((1 - fx) * read(left, top) + fx * read(left + 1, top))
    + fy * ((1 - fx) * read(left, top + 1) + fx * read(left + 1, top + 1))
}

/** Resample a plane by a target→source affine. Transparent samples outside
 * source bounds use zero coverage. The target owns its independent values. */
export function transformImageCoverage(source: ImageCoverage, targetToSource: Matrix2D): ImageCoverage {
  const { width, height } = source
  const result = imageCoverage(width, height)
  const { a, b, c, d, e, f } = targetToSource
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    result.values[y * width + x] = sampleImageCoverage(source, a * (x + .5) + c * (y + .5) + e, b * (x + .5) + d * (y + .5) + f)
  }
  return result
}

/** Read scalar coverage from an unpremultiplied RGBA8 buffer's alpha byte. */
export function alphaImageCoverage(data: Uint8ClampedArray, width: number, height: number): ImageCoverage {
  const coverage = imageCoverage(width, height)
  for (let i = 0; i < coverage.values.length; i++) coverage.values[i] = data[i * 4 + 3] / 255
  return coverage
}
