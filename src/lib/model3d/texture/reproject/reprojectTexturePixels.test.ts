import { describe, expect, it } from 'vitest'
import type { TextureFaceIdDomain } from '../textureFaceIds'
import { reprojectTexturePixels } from './reprojectTexturePixels'
import type { TextureReprojectionRequest } from './textureReprojection'

const source: TextureFaceIdDomain = { topology: 'quad', triangles: [
  { id: 'left', ordinal: 0, uv: [[0, 0], [1, 0], [1, 1]] },
  { id: 'right', ordinal: 1, uv: [[0, 0], [1, 1], [0, 1]] },
] }
const target: TextureFaceIdDomain = { topology: source.topology, triangles: [
  { id: 'left', ordinal: 0, uv: [[1, 0], [0, 0], [0, 1]] },
  { id: 'right', ordinal: 1, uv: [[1, 0], [0, 1], [1, 1]] },
] }
const width = 8, height = 8
const keys = { sourceKey: 'source', sourceBakeKey: 'bake', targetKey: 'target' }
const red = [235, 40, 20, 255], blue = [12, 70, 219, 255]

/** Build straight RGBA bytes in top-left row-major order. */
function image(sample: (x: number) => number[]): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) pixels.set(sample(i % width), i * 4)
  return pixels
}

const base: TextureReprojectionRequest = { ...keys, source, target, width, height, port: 'map',
  pixels: image(x => x < 4 ? red : blue) }

describe('Texture Set UV reprojection', () => {
  it('copies Base Color by surface identity under a horizontal mirror', () => {
    const out = reprojectTexturePixels(base)
    expect(out.pixels).toEqual(image(x => x < 4 ? blue : red))
    expect(out.covered).toBe(width * height)
    expect(out.overlaps).toBe(0)
    expect(base.pixels).toEqual(image(x => x < 4 ? red : blue))
  })

  it('converts normals between reflected frames and keeps a flat normal neutral', () => {
    const normals = Float32Array.from(Array.from({ length: 6 }, () => [0, 0, 1]).flat())
    const frames = {
      source: { normals, tangents: Float32Array.from(Array.from({ length: 6 }, () => [1, 0, 0, 1]).flat()) },
      target: { normals, tangents: Float32Array.from(Array.from({ length: 6 }, () => [-1, 0, 0, -1]).flat()) },
    }
    const out = reprojectTexturePixels({ ...base, port: 'normalMap', frames,
      pixels: image(x => x < 4 ? [218, 128, 218, 255] : [128, 128, 255, 255]) })
    expect(out.pixels).toEqual(image(x => x < 4 ? [128, 128, 255, 255] : [37, 128, 218, 255]))
  })

  it('dilates only open texels and rejects insufficient mip clearance', () => {
    const size = 32
    const inset: TextureFaceIdDomain = { ...target, triangles: [
      { id: 'left', ordinal: 0, uv: [[.75, .25], [.25, .25], [.25, .75]] },
      { id: 'right', ordinal: 1, uv: [[.75, .25], [.25, .75], [.75, .75]] },
    ] }
    const filled = new Uint8ClampedArray(size * size * 4)
    for (let i = 0; i < filled.length; i += 4) filled.set(red, i)
    const request = { ...base, width: size, height: size, target: inset, pixels: filled,
      mip: { level: 0, faceIslands: { left: 'i0', right: 'i0' } } }
    const result = reprojectTexturePixels(request)
    const pixel = (x: number, y: number) => Array.from(result.pixels.slice((y * size + x) * 4, (y * size + x) * 4 + 4))
    expect(result.mip).toMatchObject({ sampledLevel: 1, requiredBorder: 3, edgeClearance: 8 })
    expect(result.covered).toBe(256)
    expect(pixel(5, 16)).toEqual(red)
    expect(pixel(4, 16)).toEqual([0, 0, 0, 0])
    expect(() => reprojectTexturePixels({ ...request, target })).toThrow('border margin')
  })

  it('rejects unmatched corners and out-of-tile UVs, and detects ambiguous destination texels', () => {
    expect(() => reprojectTexturePixels({ ...base, target: { ...target, topology: 'different' } })).toThrow('matching')
    const sheets: TextureFaceIdDomain = { ...target, triangles: [target.triangles[0],
      { ...target.triangles[1], uv: target.triangles[0].uv }] }
    expect(reprojectTexturePixels({ ...base, target: sheets }).overlaps).toBeGreaterThan(0)
    const outside: TextureFaceIdDomain = { ...target, triangles: [target.triangles[0],
      { ...target.triangles[1], uv: [[1.1, 0], [0, 1], [1, 1]] }] }
    expect(() => reprojectTexturePixels({ ...base, target: outside })).toThrow('tile 1001')
  })
})
