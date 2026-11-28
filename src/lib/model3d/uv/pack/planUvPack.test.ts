import { describe, expect, it } from 'vitest'
import type { UvPoint } from '../modelUvChannels'
import { buildUvTopology, type UvMeshFace } from '../uvTopology'
import { uvFaceTriangles } from '../uvWinding'
import { planUvPack, type UvPackOptions } from './planUvPack'
import { packRectangle, rotatePackShape, translatePackShape, uvPackShape } from './uvPackGeometry'
import { rasterizePackShape, UvPackRaster } from './UvPackRaster'
import { searchUvPack } from './searchUvPack'
import { validateUvPack } from './validateUvPack'
import { setUvPackPolicy, setUvPackTile, uvPackPolicyForFaces, uvPackPolicyIndex, validUvPacking } from './uvPackingSource'
import { uvTileForPoints } from '../uvTiles'

const resolution = [4096, 4096] as const
const options: UvPackOptions = { profile: 'contour', gap: 8, border: 4, rasterCell: 64, rotate: false, allowHoles: true }

interface Patch { xs: readonly number[]; ys: readonly number[]; cells: readonly UvPoint[]; offset?: UvPoint }

/** Build disconnected charts or connected grid-cell fixtures with authored
 * stable UV point IDs. All positions and expected dimensions are in pixels. */
function fixture(patches: readonly Patch[]) {
  const points: Record<string, UvPoint> = {}, faces: UvMeshFace[] = [], islands: string[] = []
  let corner = 0, vertex = 0
  for (const { xs, ys, cells, offset: [u, v] = [0, 0] } of patches) {
    islands.push(`i${faces.length}`)
    const base = vertex
    for (const y of ys) for (const x of xs) points[`p${vertex++}`] = [(x + u) / resolution[0], (y + v) / resolution[1]]
    for (const [x, y] of cells) {
      const a = y * xs.length + x, b = a + 1, c = b + xs.length, d = c - 1
      for (const triangle of [[a, b, c], [a, c, d]]) faces.push({ id: `f${faces.length}`, corners: triangle.map(i => ({
        id: `c${corner++}`, vertexId: `v${base + i}`, position: [xs[i % xs.length], ys[Math.floor(i / xs.length)], base],
      })) })
    }
  }
  const topology = buildUvTopology(faces, { id: 'uv_test', set: 0, name: 'UV0', points }, item => `p${item.vertexId.slice(1)}`)
  return { topology, islands, pins: {}, faceIds: [], resolution }
}

const rect = (width: number, height: number, offset?: UvPoint): Patch => ({ xs: [0, width], ys: [0, height], cells: [[0, 0]], offset })
const concave: Patch = { xs: [0, 1024, 3072], ys: [0, 1024, 3072], cells: [[0, 0], [1, 0], [0, 1]], offset: [256, 256] }

describe('UV contour packing', () => {
  it('nests a rectangle into an L notch at fixed density and proves the rectangle profile cannot find that fit', () => {
    const source = fixture([concave, rect(1800, 1800)])
    const result = planUvPack({ ...source, options })
    expect(result.placements.map(item => item.turn)).toEqual([0, 0])
    expect(result.edgeClearance).toBeGreaterThanOrEqual(4)
    expect(result.minimumGap?.pixels).toBeGreaterThanOrEqual(8)
    expect(result.placedCoverage).toBeCloseTo((3072 ** 2 - 2048 ** 2 + 1800 ** 2) / 4096 ** 2, 12)
    expect(planUvPack({ ...source, options })).toEqual(result)
    expect(() => planUvPack({ ...source, options: { ...options, profile: 'rectangle' } })).toThrow('No complete rectangle layout')
  })

  it('recovers an exact 8 px contact from a coarse raster without admitting a short gap', () => {
    const source = fixture([rect(2000, 4000), rect(2080, 4000)])
    const result = planUvPack({ ...source, options: { ...options, rasterCell: 512 } })
    expect(result.edgeClearance).toBe(4)
    expect(result.minimumGap?.pixels).toBe(8)
    const a = { id: 'i0', shape: packRectangle([4, 4, 2084, 4004]) }
    const b = { id: 'i2', shape: packRectangle([2091.999, 4, 4091.999, 4004]) }
    expect(() => validateUvPack([a, b], [], [0, 0, 4096, 4096], 8, 4)).toThrow('8 px gap')
    expect(() => validateUvPack([{ ...a, shape: packRectangle([3, 4, 2083, 4004]) }], [], [0, 0, 4096, 4096], 8, 4)).toThrow('border margin')
  })

  it('reserves thin diagonals conservatively, including cells missed by their centers', () => {
    const triangle = { faceId: 'f0', uv: [[0, 0], [1, 1], [1, .99]] as const }
    const shape = uvPackShape([triangle], [16, 16])!
    const mask = rasterizePackShape(shape, 4, [0, 0, 4, 4])
    expect(mask.get(1)).toEqual([[0, 3]])
    expect(mask.get(3)).toEqual([[2, 4]])
  })

  it('skips only proven occupied columns and finds a complete 200-island 4K layout', () => {
    const raster = new UvPackRaster(16, 256, 256)
    raster.occupy(packRectangle([0, 0, 64, 32]))
    const mask = raster.prepare(packRectangle([0, 0, 15, 15]))
    expect(raster.nextColumn(mask, 0, 1)).toBe(6)
    expect(raster.nextColumn(mask, 6, 1)).toBe(6)
    const moving = Array.from({ length: 200 }, (_, id) => ({ id: `i${id}`, tiles: [1001], turns: [0, 1, 2, 3] as const,
      shape: packRectangle([0, 0, 64 + (id * 37) % 110, 60 + (id * 53) % 114]) }))
    const result = searchUvPack({ moving, bins: [{ tile: 1001, fixed: [], resolution, usable: [4, 4, 4092, 4092] }], gap: 8, rasterCell: 16 })
    expect(result.placements).toHaveLength(200)
    expect(result.attempts).toBeLessThan(100_000)
    const byId = new Map(moving.map(item => [item.id, item.shape]))
    const packed = result.placements!.map(({ id, turn, offset }) => ({ id,
      shape: translatePackShape(rotatePackShape(byId.get(id)!, turn), ...offset) }))
    const confirmed = validateUvPack(packed, [], [0, 0, 4096, 4096], 8, 4)
    expect(confirmed.minimumGap?.pixels).toBeGreaterThanOrEqual(8)
    expect(confirmed.edgeClearance).toBeGreaterThanOrEqual(4)
  })

  it('packs into a real hole only when nesting is allowed', () => {
    const ring: Patch = { xs: [0, 736, 2864, 3600], ys: [0, 736, 2864, 3600], cells: [
      [0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2],
    ] }
    const source = fixture([ring, rect(2000, 2000, [300, 300])])
    const result = planUvPack({ ...source, options })
    expect(result.minimumGap?.pixels).toBeGreaterThanOrEqual(8)
    expect(result.placedCoverage).toBeCloseTo((3600 ** 2 - 2128 ** 2 + 2000 ** 2) / 4096 ** 2, 12)
    expect(() => planUvPack({ ...source, options: { ...options, allowHoles: false } })).toThrow('No complete contour layout')
  })

  it('protects unselected and hard-pinned islands, a reserved region and the physical UV area', () => {
    const source = fixture([rect(300, 600), rect(500, 500, [1024, 1024]), rect(256, 256, [1792, 1024])])
    const result = planUvPack({ ...source, faceIds: ['f0', 'f5'], pins: { c12: { uv: [1792 / 4096, .25] } },
      options: { ...options, region: [.25, .25, .75, .75], reserved: [[.25, .5, .75, .75]] } })
    expect(result.protected).toEqual([{ id: 'i2', reason: 'unselected' }, { id: 'i4', reason: 'hard pin' }])
    expect(Object.keys(result.points ?? {})).toEqual(['p0', 'p1', 'p3', 'p2'])
    expect(result.minimumGap?.pixels).toBeGreaterThanOrEqual(8)
    const triangles = ['f0', 'f1'].flatMap(id => uvFaceTriangles(source.topology.faces.get(id)!, corner => result.points![corner.pointId]))
    expect(uvPackShape(triangles, resolution)?.area).toBe(300 * 600)
    expect(triangles.flatMap(triangle => triangle.uv).every(([u, v]) => u > .25 && u < .75 && v > .25 && v < .5)).toBe(true)
    expect(() => planUvPack({ ...source, options: { ...options, region: [0, 0, .07, 1] } })).toThrow('current texel density')
  })

  it('rotates in rectangular texture pixels and carries soft pin targets with the chart', () => {
    const source = fixture([rect(1800, 800)])
    const result = planUvPack({ ...source, resolution: [4096, 2048], pins: { c0: { uv: [0, 0], weight: .4 } }, options: {
      ...options, rotate: true, region: [0, 0, .12, 1],
    } })
    expect(result.placements[0].turn).toBe(1)
    expect(result.pins?.c0).toEqual({ uv: result.points?.p0, weight: .4 })
    const triangles = ['f0', 'f1'].flatMap(id => uvFaceTriangles(source.topology.faces.get(id)!, corner => result.points![corner.pointId]))
    const packed = uvPackShape(triangles, [4096, 2048])!
    expect(packed.area).toBe(1800 * 400)
    expect(packed.bounds[2] - packed.bounds[0]).toBe(400)
    expect(packed.bounds[3] - packed.bounds[1]).toBe(1800)
  })

  it('conserves the center, scale and tile while independently toggling rotation', () => {
    const source = fixture([rect(1600, 768, [1024, 1024])])
    const faces = ['f0', 'f1']
    const fixed = { position: true, scale: true, tile: 1001 } as const
    const local: UvPackOptions = { ...options, rotate: true, scale: .5,
      region: [1280 / 4096, 512 / 4096, 2304 / 4096, 2304 / 4096] }
    const packing = setUvPackPolicy(undefined, faces, fixed)
    const result = planUvPack({ ...source, packing, options: local })
    expect(result.placements[0].turn).toBe(1)
    expect(result.placements[0].tile).toBe(1001)
    const readShape = (points: Record<string, UvPoint> | Readonly<Record<string, UvPoint>>) => uvPackShape(faces.flatMap(id =>
      uvFaceTriangles(source.topology.faces.get(id)!, corner => points[corner.pointId] ?? corner.uv)), resolution)!
    const placed = readShape(result.points!)
    expect(placed.bounds).toEqual([1440, 608, 2208, 2208])
    expect(placed.area).toBe(1600 * 768)
    const rotationLocked = setUvPackPolicy(packing, faces, { ...fixed, rotation: true })
    expect(() => planUvPack({ ...source, packing: rotationLocked, options: local })).toThrow('No complete contour layout')
    const scaleUnlocked = setUvPackPolicy(rotationLocked, faces, { ...fixed, rotation: true, scale: undefined })
    const scaled = planUvPack({ ...source, packing: scaleUnlocked, options: local })
    expect(scaled.placements[0].turn).toBe(0)
    expect(readShape(scaled.points!).bounds).toEqual([1424, 1216, 2224, 1600])
  })

  it('respects allowed and locked tiles while keeping area in heterogeneous image pixels', () => {
    const source = fixture([rect(700, 600, [1024, 1024]), rect(600, 400, [256, 256])])
    let packing = setUvPackTile(undefined, 1002, [2048, 8192])
    packing = setUvPackPolicy(packing, ['f0', 'f1'], { tile: 1001, allowed: [1001, 1002] })
    packing = setUvPackPolicy(packing, ['f2', 'f3'], { allowed: [1002] })
    const result = planUvPack({ ...source, packing, options })
    expect(result.placements.map(placement => [placement.id, placement.tile]).sort()).toEqual([['i0', 1001], ['i2', 1002]])
    expect(result.tiles.map(({ tile, edgeClearance }) => [tile, edgeClearance])).toEqual([[1001, 4], [1002, 4]])
    expect(result.transfers).toEqual([{ id: 'i2', from: 1001, to: 1002, scale: 1 }])
    const triangles = ['f2', 'f3'].flatMap(id => uvFaceTriangles(source.topology.faces.get(id)!, corner => result.points![corner.pointId]))
    const pixels = uvPackShape(triangles, [2048, 8192], [1, 0])!
    expect(pixels.bounds).toEqual([4, 4, 604, 404])
    expect(pixels.area).toBe(600 * 400)
    expect(() => planUvPack({ ...source, packing, options: { ...options, targetTiles: [1002] } })).toThrow('satisfies the pack locks')
    expect(uvTileForPoints([[1, 0], [2, 1]])).toBe(1002)
    expect(uvTileForPoints([[.99, .1], [1.02, .2]])).toBeUndefined()
    const spanning = fixture([rect(128, 200, [4000, 0])])
    expect(() => planUvPack({ ...spanning, packing: setUvPackTile(undefined, 1002, [2048, 8192]), options })).toThrow('crosses a tile boundary')
  })

  it('retains rules on source faces after a split and diagnoses incompatible merged tile locks', () => {
    const tiles = setUvPackTile(undefined, 1002, [1024, 1024])
    let packing = setUvPackPolicy(tiles, ['f0', 'f1'], { tile: 1001, rotation: true })
    packing = setUvPackPolicy(packing, ['f1'], { tile: 1002 })
    const reopened = JSON.parse(JSON.stringify(packing))
    expect(validUvPacking(reopened)).toBe(true)
    const index = uvPackPolicyIndex(reopened)
    expect(uvPackPolicyForFaces(index, ['f0']).rotation).toBe(true)
    expect(uvPackPolicyForFaces(index, ['f1']).tile).toBe(1002)
    expect(() => uvPackPolicyForFaces(index, ['f0', 'f1'])).toThrow('conflicting tile locks')
    expect(validUvPacking({ ...packing, tiles: {} })).toBe(false)
  })
})
