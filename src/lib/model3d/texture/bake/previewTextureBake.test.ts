import { describe, expect, it } from 'vitest'
import type { BakePoint, BakeTargetTriangle, BakeTriangle, TextureBakePreviewRequest } from './textureBakeSource'
import { bakeTextureRows, previewTextureBake } from './previewTextureBake'
import { validBakeOutputSize } from './textureBakeOutput'
import { assertMeshBakeRecords, validGeneratedTextureAsset } from './meshBakeRecords'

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
  it('samples full-resolution rows with the same coordinates and ownership as the preview kernel', () => {
    const width = 144, height = 183
    const source = square(.04).map(triangle => ({ ...triangle, normals: [[.4, 0, .9], [0, .4, .9], [0, 0, 1]] as const }))
    const request = { ...settings, target, source, width, height, mode: 'normal' as const }
    const whole = previewTextureBake(request)
    const image = new Uint8ClampedArray(width * height * 4)
    const stripes: number[] = []
    const counts = bakeTextureRows(request, (row, pixels) => {
      stripes.push(row)
      image.set(pixels, row * width * 4)
    })
    expect(stripes).toEqual([0, 128])
    expect(counts).toEqual(whole.counts)
    expect(Buffer.from(image).equals(Buffer.from(whole.normalPixels!))).toBe(true)
  })

  it('validates portable 4K assets and shares the decoded pixel budget at import', () => {
    const size = [4096, 4096] as const
    const assetId = 'normal_bake_' + '0'.repeat(32)
    expect(() => assertMeshBakeRecords([{
      tile: 1001, assetId, uvChannelId: 'uv_0', targetKey: '0'.repeat(16), size,
      profile: 'mikk-gltf-v1', sourceName: 'Relief', inward: .1, outward: .1,
      counts: { hit: 1, miss: 0, multiple: 0, uvOverlap: 0 },
    }], 'normal')).not.toThrow()
    expect(validGeneratedTextureAsset({ id: assetId, name: 'Relief.png', type: 'image',
      url: 'data:image/png;base64,iVBORw0KGgo=', width: size[0], height: size[1] })).toBe(true)
    expect(validBakeOutputSize(8192, 4096)).toBe(true)
    expect(validBakeOutputSize(8192, 8192)).toBe(false)
  })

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

  it('bakes only nearby blockers and preserves neutral pixels on misses and overlap', () => {
    const a: BakePoint = [.5, 0, .04], b: BakePoint = [.5, 1, .04]
    const c: BakePoint = [.5, 1, .64], d: BakePoint = [.5, 0, .64]
    const wall: BakeTriangle[] = [{ ordinal: 2, positions: [a, b, c] }, { ordinal: 3, positions: [a, c, d] }]
    const source = [...square(.04), ...wall]
    const settings = { mode: 'ao', aoRadius: .25 } as const
    const result = run(source, settings)
    const pixel = (x: number, y: number) => (y * 24 + x) * 4
    expect(result.counts.hit).toBe(576)
    expect(result.aoPixels![pixel(10, 12)]).toBeLessThan(210)
    expect(result.aoPixels![pixel(0, 12)]).toBe(255)
    expect(result.aoPixels).toEqual(run(source, settings).aoPixels)
    expect(run(source, { ...settings, aoRadius: .01 }).aoPixels!.every(byte => byte === 255)).toBe(true)
    expect(run(source, { ...settings, outward: .02 }).aoPixels!.every(byte => byte === 255)).toBe(true)
    const duplicate = target.map(face => ({ ...face, ordinal: face.ordinal + 2 }))
    const overlap = run(source, { ...settings, target: [...target, ...duplicate] })
    expect(overlap.counts.uvOverlap).toBe(552)
    expect(overlap.aoPixels![pixel(10, 12)]).toBe(255)
    expect(() => run(source, { ...settings, aoRadius: Number.NaN })).toThrow('occlusion distance')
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
    expect(() => run(square(.04), { outward: 0, inward: 0 })).toThrow('cage limits')
  })
})
