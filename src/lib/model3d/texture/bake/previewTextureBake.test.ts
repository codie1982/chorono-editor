import { describe, expect, it } from 'vitest'
import type { BakePoint, BakeTargetTriangle, BakeTriangle, TextureBakePreviewRequest } from './textureBakeSource'
import { previewTextureBake } from './previewTextureBake'

function square(z: number, x = 0): BakeTriangle[] {
  const p0: BakePoint = [x, 0, z], p1: BakePoint = [x + 1, 0, z], p2: BakePoint = [x + 1, 1, z], p3: BakePoint = [x, 1, z]
  return [{ ordinal: 0, positions: [p0, p1, p2] }, { ordinal: 1, positions: [p0, p2, p3] }]
}

const normal = [0, 0, 1] as const
const target: BakeTargetTriangle[] = square(0).map(triangle => ({
  ...triangle, normals: [normal, normal, normal], uv: triangle.ordinal ? [[0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 0], [1, 1]],
}))
const settings = { width: 24, height: 24, outward: .1, inward: .1, tile: 1001 } as const
const run = (source: BakeTriangle[], change: Partial<TextureBakePreviewRequest> = {}) =>
  previewTextureBake({ ...settings, target, source, ...change })

describe('Texture Bake cage preview', () => {
  it('traces a world-space cage across a continuous quad without duplicate diagonal hits', () => {
    const source = [...square(.04), ...Array.from({ length: 10 }, (_, i) => square(.01, i + 2)).flat()]
    const result = run(source)
    expect(result.counts).toEqual({ hit: 576, miss: 0, multiple: 0, uvOverlap: 0 })
    expect(Array.from(result.pixels.slice(0, 4))).toEqual([36, 185, 154, 255])
    expect(run(source, { outward: .03 }).counts).toEqual({ hit: 0, miss: 576, multiple: 0, uvOverlap: 0 })
    expect(run(square(-.05), { inward: .02 }).counts.miss).toBe(576)
  })

  it('reports separate-depth hits and distinguishes overlapping low UVs from shared edges', () => {
    expect(run([...square(.04), ...square(-.02)]).counts.multiple).toBe(576)
    const duplicate = target.map(item => ({ ...item, ordinal: item.ordinal + 2 }))
    const result = run(square(.02), { target: [...target, ...duplicate] })
    expect(result.counts).toEqual({ hit: 24, miss: 0, multiple: 0, uvOverlap: 552 })
    expect(result.degenerateFaces).toBe(0)
  })

  it('samples only the requested UDIM tile and reports isolated degenerate coordinates', () => {
    const moved = target.map(({ uv: [[a, b], [c, d], [e, f]], ...item }): BakeTargetTriangle => ({
      ...item, uv: [[a + 1, b], [c + 1, d], [e + 1, f]],
    }))
    const pinched: BakeTargetTriangle = { ...target[0], uv: [[.1, .2], [.1, .2], [.1, .2]] }
    expect(run(square(.04), { tile: 1002, target: [...moved, pinched] }).counts.hit).toBe(576)
    const empty = run(square(.04), { target: [...moved, pinched] })
    expect(empty.degenerateFaces).toBe(1)
    expect(empty.pixels.some(Boolean)).toBe(false)
    expect(() => run(square(.04), { outward: 0, inward: 0 })).toThrow('preview limits')
  })
})
