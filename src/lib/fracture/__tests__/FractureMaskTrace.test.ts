import { describe, expect, it } from 'vitest'
import type { FracturePoint2D } from '@/lib/types/fracture'
import { FRACTURE_MAX_MASK_DIMENSION, traceFractureMask } from '../FractureMaskTrace'

type Pixel = number | readonly [number, number, number, number]

/** Rasterize analytical fixtures independent of the thinning algorithm. */
function raster(width: number, height: number, value: (x: number, y: number) => Pixel) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = value(x, y)
      rgba.set(typeof pixel === 'number' ? [pixel, pixel, pixel, 255] : pixel, 4 * (y * width + x))
    }
  }
  return { width, height, rgba }
}

const threshold = .6
function trace(width: number, height: number, mask: (x: number, y: number) => Pixel, gapTolerancePx = 0) {
  return traceFractureMask(raster(width, height, mask), { threshold, gapTolerancePx })
}

function point(x: number, y: number): FracturePoint2D {
  return { x, y }
}

/** Ignore traversal direction when locating an analytical edge. */
function includesEdge(paths: readonly (readonly FracturePoint2D[])[], a: FracturePoint2D, b: FracturePoint2D): boolean {
  const equals = (point: FracturePoint2D, other: FracturePoint2D) => point.x === other.x && point.y === other.y
  return paths.some(path => path.length === 2 && (
    equals(path[0], a) && equals(path[1], b) || equals(path[1], a) && equals(path[0], b)
  ))
}

describe('Mask Map raster crack centerlines', () => {
  it('places a two-texel central crack exactly at x=50 along a 100 × 40 raster', () => {
    const mask = raster(100, 40, x => x === 49 || x === 50 ? 255 : 0)
    const before = mask.rgba.slice()
    const result = traceFractureMask(mask, { threshold: 1, gapTolerancePx: 0 })
    expect(result).toEqual([[point(50, 0), point(50, 40)]])
    expect(traceFractureMask(mask, { threshold: 1, gapTolerancePx: 0 })).toEqual(result)
    expect(mask.rgba).toEqual(before)
  })

  it('thins a blurred thick stripe and ignores white RGB below effective alpha', () => {
    const result = trace(24, 16, (x, y) => {
      if (x === 4 && y === 5) return [255, 255, 255, 130]
      const distance = Math.abs(x - 11.5)
      return distance <= 1.5 ? 255 : distance <= 2.5 ? 175 : distance <= 3.5 ? 145 : 0
    })
    expect(result).toEqual([[point(12, 0), point(12, 16)]])
  })

  it('extends a diagonal precisely to the two raster corners', () => {
    expect(trace(8, 8, (x, y) => x === y ? 255 : 0)).toEqual([[point(0, 0), point(8, 8)]])
  })

  it('retains a three-way T and diagonal Y with one exact shared junction', () => {
    const tee = trace(11, 11, (x, y) => y === 5 || (x === 5 && y >= 5) ? 255 : 0)
    expect(tee).toHaveLength(3)
    const junction = point(5.5, 5.5)
    expect(includesEdge(tee, point(0, 5.5), junction)).toBe(true)
    expect(includesEdge(tee, point(11, 5.5), junction)).toBe(true)
    expect(includesEdge(tee, point(5.5, 11), junction)).toBe(true)
    const fork = trace(11, 11, (x, y) => (y <= 5 && Math.abs(x - 5) === 5 - y)
      || (y >= 5 && x === 5) ? 255 : 0)
    expect(fork).toHaveLength(3)
    expect(includesEdge(fork, point(0, 0), junction)).toBe(true)
    expect(includesEdge(fork, point(11, 0), junction)).toBe(true)
    expect(includesEdge(fork, point(5.5, 11), junction)).toBe(true)
  })

  it('preserves the three connected arms of a six-texel thick T', () => {
    const tee = trace(48, 32, (x, y) => (y >= 7 && y <= 12) || (x >= 21 && x <= 26 && y >= 7) ? 255 : 0)
    expect(tee).toHaveLength(3)
    const endings = tee.flatMap(path => [path[0], path[path.length - 1]])
    expect(endings.filter(p => p.x === 0 || p.x === 48 || p.y === 32)).toEqual(
      expect.arrayContaining([point(0, 10), point(48, 10), point(24, 32)]))
    const shared = endings.filter(p => p.x > 0 && p.x < 48 && p.y < 32)
    expect(shared).toHaveLength(3)
    shared.slice(1).forEach(p => expect(p).toBe(shared[0]))
  })

  it('keeps a closed ring and ignores isolated white samples', () => {
    const paths = trace(12, 12, (x, y) => {
      const edge = (x === 3 || x === 8) && y >= 3 && y <= 8
        || (y === 3 || y === 8) && x >= 3 && x <= 8
      return edge || x === 1 && y === 10 ? 255 : 0
    })
    expect(paths).toHaveLength(1)
    const ring = paths[0]
    expect(ring[0]).toEqual(ring.at(-1))
    expect(ring).toHaveLength(5)
    expect(ring).toContainEqual(point(3.5, 3.5))
    expect(ring).toContainEqual(point(8.5, 8.5))
  })

  it('bridges a two-dark-pixel gap at tolerance two without fabricating boundary contact', () => {
    const mask = (x: number, y: number) => x === 4 && (y >= 1 && y <= 4 || y >= 7 && y <= 9) ? 255 : 0
    const open = trace(10, 12, mask, 1)
    expect(open).toHaveLength(2)
    expect(includesEdge(open, point(4.5, 1.5), point(4.5, 4.5))).toBe(true)
    expect(includesEdge(open, point(4.5, 7.5), point(4.5, 9.5))).toBe(true)
    const joined = trace(10, 12, mask, 2)
    expect(joined).toHaveLength(3)
    expect(includesEdge(joined, point(4.5, 4.5), point(4.5, 7.5))).toBe(true)
  })

  it('preserves nearby parallel cracks and leaves a gap obstructed by a third crack', () => {
    const parallel = (x: number, y: number) => (x === 3 || x === 7) && y >= 2 && y <= 9 ? 255 : 0
    expect(trace(12, 12, parallel, 5)).toEqual(trace(12, 12, parallel))
    const obstructed = (x: number, y: number) => (x === 5 && (y < 3 || y > 7)) || y === 5 ? 255 : 0
    expect(trace(11, 11, obstructed, 6)).toEqual(trace(11, 11, obstructed))
  })

  it('rejects empty and over-budget inputs before creating cut geometry', () => {
    expect(() => trace(8, 8, () => [255, 255, 255, 100])).toThrow(/no traceable/)
    expect(() => traceFractureMask({ width: FRACTURE_MAX_MASK_DIMENSION + 1, height: 1, rgba: new Uint8Array(0) },
      { threshold, gapTolerancePx: 0 })).toThrow(/pixel budget/)
  })
})
