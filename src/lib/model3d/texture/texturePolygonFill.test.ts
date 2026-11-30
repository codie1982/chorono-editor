import { describe, expect, it } from 'vitest'
import type { UvPoint } from '../uv/modelUvChannels'
import { buildUvTopology, type UvMeshFace } from '../uv/uvTopology'
import { rasterTextureLayers } from './rasterTextureLayers'
import type { TextureFaceIdDomain } from './textureFaceIds'
import { assertTextureLayers, type TextureLayer } from './textureLayerSource'
import { planTexturePolygonFill } from './texturePolygonFill'
import type { TextureUvTriangle } from './textureSurfaceProjection'

/** Two edge-connected quads with separated UV islands and a disconnected
 * chart with its own source vertices. */
function patch() {
  const charts = [
    { vertices: [0, 1, 2, 3], uv: [[.25, .25], [.75, .25], [.75, .75], [.25, .75]] },
    { vertices: [1, 4, 5, 2], uv: [[1.25, .25], [1.75, .25], [1.75, .75], [1.25, .75]] },
    { vertices: [6, 7, 8, 9], uv: [[2.25, .25], [2.75, .25], [2.75, .75], [2.25, .75]] },
  ] as const
  const points: Record<string, UvPoint> = {}
  const faces: UvMeshFace[] = charts.map(({ vertices, uv }, face) => ({
    id: `f${face}`, corners: vertices.map((vertex, index) => {
      const id = `c${face * 4 + index}`
      points[id] = uv[index]
      return { id, vertexId: `v${vertex}`, position: [vertex, index, 0] }
    }),
  }))
  const topology = buildUvTopology(faces, { id: 'uv_test', name: 'UV0', set: 0, points }, corner => corner.id)
  const domain: TextureFaceIdDomain = { topology: 'a'.repeat(16), triangles: charts.flatMap(({ uv }, face) =>
    ([[uv[0], uv[1], uv[2]], [uv[0], uv[2], uv[3]]] as TextureUvTriangle[]).map((triangle, sub) => ({
      id: `f${face}`, ordinal: 2 * face + sub, uv: triangle,
    }))) }
  return { topology, domain }
}

const brush = { value: '#44bbdd', opacity: .5 }
const hit = { id: 'f0', ordinal: 0 }
const tileNumbers = [1001, 1002, 1003]

describe('Polygon Fill marks', () => {
  it('distinguishes draw triangles, polygons, islands and linked mesh edges without crossing a slot', () => {
    const { topology, domain } = patch()
    const plan = (mode: 'triangle' | 'polygon' | 'island' | 'mesh', faces = domain) =>
      planTexturePolygonFill(faces, hit, mode, topology, tileNumbers, brush)
    expect(plan('triangle')?.triangles.map(item => item.ordinal)).toEqual([0])
    expect(plan('polygon')?.triangles.map(item => item.ordinal)).toEqual([0, 1])
    expect(plan('island')?.triangles.map(item => item.ordinal)).toEqual([0, 1])
    expect(plan('mesh')?.triangles.map(item => item.ordinal)).toEqual([0, 1, 2, 3])
    expect(plan('mesh')?.tiles).toEqual([1001, 1002])
    expect(plan('mesh', { ...domain, triangles: domain.triangles.filter(face => face.id !== 'f1') })?.tiles).toEqual([1001])
    expect(planTexturePolygonFill(domain, { ...hit, ordinal: 3 }, 'triangle', topology, tileNumbers, brush)).toBeUndefined()
  })

  it('fills union coverage once, respects paint mask mode and validates the saved UV captures', () => {
    const { topology, domain } = patch()
    const withOverlap = { ...domain, triangles: [...domain.triangles, { ...domain.triangles[0], ordinal: 6 }] }
    const mark = planTexturePolygonFill(withOverlap, hit, 'mesh', topology, [1001], brush)!
    const layer: TextureLayer = { id: 'tl_fill', name: 'Polygon paint', kind: 'paint', port: 'map',
      opacity: 1, enabled: true, strokes: [mark] }
    const raster = (tile: number, ...layers: TextureLayer[]) => rasterTextureLayers({ port: 'map', width: 16, height: 16, layers, tile })
    const pixel = (bytes: Uint8ClampedArray, x: number, y: number) => Array.from(bytes.slice((y * 16 + x) * 4, (y * 16 + x) * 4 + 4))
    expect(pixel(raster(1001, layer), 10, 10)).toEqual([68, 187, 221, 128])
    expect(pixel(raster(1001, layer), 5, 5)).toEqual([68, 187, 221, 128])
    expect(pixel(raster(1001, layer), 2, 2)).toEqual([0, 0, 0, 0])
    expect(raster(1002, layer).some(Boolean)).toBe(false)
    expect(() => assertTextureLayers(JSON.parse(JSON.stringify([layer])))).not.toThrow()
    expect(() => assertTextureLayers([{ ...layer, strokes: [{ ...mark, tiles: [1001, 1001] }] }])).toThrow('polygon fill')
    expect(() => assertTextureLayers([{ ...layer, strokes: [{ ...mark, triangles: [mark.triangles[0], mark.triangles[0]] }] }])).toThrow('triangle')

    const masked: TextureLayer = { ...layer, mask: { source: { kind: 'paint', value: 0, strokes: [{ ...mark, value: .5 }] }, effects: [] } }
    expect(pixel(raster(1001, masked), 10, 10)[3]).toBe(32)
  })

  it('records the same face once across registered UDIM boundaries and diagnoses an empty footprint', () => {
    const uv = [[.5, 0], [1.5, 0], [.5, 1]] as const
    const domain: TextureFaceIdDomain = { topology: 'f'.repeat(16), triangles: [{ ...hit, uv }] }
    const full = planTexturePolygonFill(domain, hit, 'triangle', undefined, [1001, 1002, 1003], brush)!
    expect(full.triangles).toEqual([{ ordinal: 0, uv }])
    expect(full.tiles).toEqual([1001, 1002])
    expect(planTexturePolygonFill(domain, hit, 'triangle', undefined, [1003], brush)).toBeUndefined()
  })
})
