import { describe, expect, it } from 'vitest'
import type { UvPoint } from '../modelUvChannels'
import { buildUvTopology, type UvMeshFace } from '../uvTopology'
import { uvFaceTriangles } from '../uvWinding'
import { planUvPack, prepareUvPack, type UvPackOptions } from './planUvPack'
import { packRectangle, rotatePackShape, translatePackShape, uvPackShape } from './uvPackGeometry'
import { rasterizePackShape, UvPackRaster } from './UvPackRaster'
import { searchUvPack, searchUvPackPass } from './searchUvPack'
import { validateUvPack } from './validateUvPack'
import { inspectUvQuality } from '../quality/inspectUvQuality'
import { createUvRigidGroup } from './uvPackGroups'
import { planUvStack } from './planUvStack'
import { runUvPackSearch, type UvPackSearchUpdate } from './runUvPackSearch'
import { uvPackClearance, type UvPackMipSettings } from './uvPackClearance'
import { setUvPackGroups, setUvPackPolicy, setUvPackTile, uvPackPolicyForFaces, uvPackPolicyIndex, validUvPacking } from './uvPackingSource'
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
  it('fits two full-tile islands into 1024² with uniform scale, gap and border', () => {
    const source = { ...fixture([rect(4096, 4096), rect(4096, 4096)]), resolution: [1024, 1024] as const }
    expect(() => planUvPack({ ...source, options })).toThrow(/0 trials.*Fit to Tile/)
    const fitted = planUvPack({ ...source, options: { ...options, fitToTile: true } })
    expect(fitted.placements).toHaveLength(2)
    expect(fitted.tiles[0].resolution).toEqual([1024, 1024])
    const [first, second] = fitted.transfers
    expect(first.scale).toBe(second.scale)
    expect(first.scale).toBeGreaterThan(.48)
    expect(first.scale).toBeLessThanOrEqual((1024 - 2 * 4 - 8) / (2 * 1024))
    expect(fitted.edgeClearance).toBeGreaterThanOrEqual(4)
    expect(fitted.minimumGap?.pixels).toBeGreaterThanOrEqual(8)
  })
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
    const result = searchUvPack({ moving, bins: [{ tile: 1001, fixed: [], resolution, usable: [4, 4, 4092, 4092], gap: 8 }], rasterCell: 16 })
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


/** Rebuild the selection graph after an edit while retaining point ownership. */
function applyPoints(topology: ReturnType<typeof buildUvTopology>, patch: Readonly<Record<string, UvPoint>> = {}) {
  const faces = Array.from(topology.faces.values())
  const points = Object.fromEntries(faces.flatMap(face => face.corners.map(corner => [
    corner.pointId, patch[corner.pointId] ?? corner.uv,
  ])))
  return buildUvTopology(faces, { id: 'uv_test', set: 0, name: 'UV0', points }, item => `p${item.vertexId.slice(1)}`)
}

describe('UV packing groups', () => {
  it('expands a partial rigid selection and preserves its shared transform and internal clearance', () => {
    const source = fixture([rect(400, 350, [256, 256]), rect(200, 260, [1024, 576]), rect(160, 160, [2048, 2048])])
    const group = createUvRigidGroup(source.topology, [], ['i0', 'i2'])
    const packing = setUvPackGroups(undefined, [group])
    const result = planUvPack({ ...source, packing, faceIds: ['f2'], options })
    expect(result.groups).toEqual([{ id: group.id, kind: 'rigid', members: ['i0', 'i2'], tile: 1001 }])
    expect(result.protected).toEqual([{ id: 'i4', reason: 'unselected' }])
    const delta = (point: string, [u, v]: UvPoint) => result.points![point].map((value, axis) => value - [u, v][axis] / 4096)
    expect(delta('p0', [256, 256])).toEqual(delta('p4', [1024, 576]))
    expect(result.placedCoverage).toBe((400 * 350 + 200 * 260) / 4096 ** 2)
    expect(() => planUvPack({ ...source, packing, faceIds: ['f2'], options: { ...options, gap: 370 } }))
      .toThrow('gap between its members')
  })

  it('allows another island in the space between rigid members with the contour profile', () => {
    const source = fixture([rect(512, 512, [256, 256]), rect(512, 512, [2816, 256]), rect(1700, 400)])
    const packing = setUvPackGroups(undefined, [createUvRigidGroup(source.topology, [], ['i0', 'i2'])])
    const region = [0, 0, 3100 / 4096, 600 / 4096] as const
    const result = planUvPack({ ...source, packing, options: { ...options, region } })
    expect(result.placements).toHaveLength(3)
    expect(result.points!.p8[0]).toBeGreaterThan(result.points!.p0[0] + 512 / 4096)
    expect(result.points!.p8[0] + 1700 / 4096).toBeLessThan(result.points!.p4[0])
    expect(() => planUvPack({ ...source, packing, options: { ...options, region, profile: 'rectangle' } }))
      .toThrow('No complete rectangle layout')
  })

  it('validates authored stack overlap pairwise, packs its master footprint once and exposes stale stacks', () => {
    const source = fixture([rect(500, 400, [256, 256]), rect(500, 400, [1300, 700]), rect(100, 140, [2200, 700])])
    const edit = planUvStack({ ...source, islands: ['i2', 'i0'], master: 'i0', bake: 'unique' })
    expect(Object.keys(edit.points!).sort()).toEqual(['p4', 'p5', 'p6', 'p7'])
    const packing = edit.packing!
    const topology = applyPoints(source.topology, edit.points)
    const quality = { ...source, topology, anisotropyLimit: 2 }
    expect(inspectUvQuality(quality).overlap.pairs).toHaveLength(2)
    expect(inspectUvQuality({ ...quality, packing }).overlap.pairs).toHaveLength(0)
    expect(inspectUvQuality({ ...quality, packing }).stacks).toMatchObject([{ master: 'i0', members: 2, bake: 'unique', valid: true }])
    const result = planUvPack({ ...source, topology, packing, options, faceIds: ['f3'] })
    expect(result.placements.map(({ id }) => id)).toEqual(['i0', 'i2'])
    expect(result.points?.p0).toEqual(result.points?.p4)
    expect(result.placedCoverage).toBe(500 * 400 / 4096 ** 2)

    const collision = applyPoints(topology, { p8: [300 / 4096, 300 / 4096] })
    const report = inspectUvQuality({ ...quality, topology: collision, packing })
    expect(report.stacks?.[0].valid).toBe(true)
    expect(report.overlap.faceIds).toEqual(expect.arrayContaining(['f0', 'f2', 'f4']))
    expect(report.overlap.pairs.every(({ a, b }) => Number(a.slice(1)) >= 4 || Number(b.slice(1)) >= 4)).toBe(true)

    const stale = applyPoints(topology, { p4: [260 / 4096, 260 / 4096] })
    const staleReport = inspectUvQuality({ ...quality, topology: stale, packing })
    expect(staleReport.stacks?.[0].valid).toBe(false)
    expect(staleReport.overlap.pairs.length).toBeGreaterThan(0)
    expect(() => planUvPack({ ...source, topology: stale, packing, options })).toThrow('is stale')
  })

  it('requires congruent source geometry and respects hard pins and tile locks when aligning a stack', () => {
    const source = fixture([rect(500, 400), rect(500, 400, [1200, 800])])
    const choice = { islands: ['i0', 'i2'], master: 'i0', bake: 'master' as const }
    expect(() => planUvStack({ ...source, ...choice, pins: { c6: { uv: [1200 / 4096, 800 / 4096] } } }))
      .toThrow('hard UV pin')
    const locked = setUvPackPolicy(setUvPackTile(undefined, 1002, [1024, 1024]), ['f2', 'f3'], { allowed: [1002] })
    expect(() => planUvStack({ ...source, ...choice, packing: locked })).toThrow('pack locks')
    expect(() => planUvStack({ ...fixture([rect(500, 400), rect(500, 410, [1200, 800])]), ...choice }))
      .toThrow('matching source topology and rigid geometry')
  })
})


describe('UV pack mip clearance', () => {
  const mip: UvPackMipSettings = { filter: 'trilinear', level: 3, footprintScale: 1 }

  it('budgets rectangular sampled mip footprints, preserving larger authored margins', () => {
    expect(uvPackClearance(resolution, 8, 4, mip)).toMatchObject({
      gap: 48, border: 17, mip: { sampledLevel: 4, dimensions: [256, 256], requiredGap: 48, requiredBorder: 17 },
    })
    expect(uvPackClearance([271, 191], 64, 4, mip)).toMatchObject({
      gap: 64, border: 18, mip: { sampledLevel: 4, dimensions: [16, 11], requiredGap: 50 },
    })
    expect(uvPackClearance(resolution, 0, 0, { ...mip, filter: 'bilinear', footprintScale: 2 })).toMatchObject({
      gap: 48, border: 17, mip: { sampledLevel: 3, dimensions: [512, 512] },
    })
    expect(uvPackClearance([3, 5], 0, 0, mip).mip).toMatchObject({ sampledLevel: 2, dimensions: [1, 1] })
    expect(uvPackClearance(resolution, 8, 4)).toEqual({ gap: 8, border: 4 })
    expect(() => uvPackClearance(resolution, 8, 4, { ...mip, footprintScale: Infinity })).toThrow('supported filter')
  })

  it('applies and confirms distinct pixel clearances when moving between UDIM sizes', () => {
    const source = fixture([rect(70, 40, [256, 256]), rect(60, 32, [768, 768]), rect(50, 29, [1280, 1280]), rect(54, 31, [1792, 1792])])
    let packing = setUvPackTile(undefined, 1002, [271, 191])
    packing = setUvPackPolicy(packing, ['f0', 'f1', 'f6', 'f7'], { tile: 1001 })
    packing = setUvPackPolicy(packing, ['f2', 'f3', 'f4', 'f5'], { allowed: [1002] })
    const result = planUvPack({ ...source, packing, options: { ...options, mip } })
    expect(result.tiles).toMatchObject([
      { tile: 1001, gap: 48, border: 17, edgeClearance: 17, minimumGap: { pixels: 48 } },
      { tile: 1002, gap: 50, border: 18, minimumGap: { islands: ['i2', 'i4'] } },
    ])
    expect(result.tiles[1].edgeClearance).toBeCloseTo(18, 9)
    expect(result.tiles[1].minimumGap?.pixels).toBeCloseTo(50, 9)
    const triangles = ['f2', 'f3'].flatMap(id => uvFaceTriangles(source.topology.faces.get(id)!, corner => result.points![corner.pointId]))
    expect(uvPackShape(triangles, [271, 191], [1, 0])?.area).toBeCloseTo(60 * 32, 8)
  })

  it('filters rigid groups by the clearance each tile requires', () => {
    const source = fixture([rect(40, 40, [128, 128]), rect(40, 40, [216, 128])])
    const group = createUvRigidGroup(source.topology, [], ['i0', 'i2'])
    const packing = setUvPackGroups(setUvPackTile(undefined, 1002, [271, 191]), [group])
    const result = planUvPack({ ...source, packing, options: { ...options, mip } })
    expect(result.groups?.[0].tile).toBe(1001)
    expect(result.minimumGap?.pixels).toBe(48)
    expect(() => planUvPack({ ...source, packing, options: { ...options, mip, targetTiles: [1002] } })).toThrow('gap between its members')
  })

  it('keeps valid tiles available when a coarse mip consumes the interior of another tile', () => {
    const source = fixture([rect(70, 40, [256, 256])])
    const packing = setUvPackTile(undefined, 1002, [16, 16])
    const result = planUvPack({ ...source, packing, options: { ...options, mip } })
    expect(result.unavailable).toEqual([{ tile: 1002, border: 17 }])
    expect(result.placements[0].tile).toBe(1001)
    expect(() => planUvPack({ ...source, packing, options: { ...options, mip, targetTiles: [1002] } }))
      .toThrow('17 px border margin leaves no room in UV tile 1002')
  })
})


describe('seeded UV pack search checkpoints', () => {
  const settings = { seed: 73, candidates: 20, seconds: 2 }
  const observer = () => ({ report: () => undefined, now: () => 0, yieldControl: async () => undefined })

  it('evaluates better candidates and reproduces the exact cursor, layout and hash after resuming', async () => {
    const source = { ...fixture([
      rect(1200, 850, [160, 32]), rect(680, 1300, [2010, 160]), rect(480, 900, [1670, 1800]),
      rect(630, 570, [40, 2250]), rect(600, 1080, [1200, 2900]), rect(780, 400, [2700, 2300]),
    ]), options: { ...options, rotate: true } }
    const quick = await runUvPackSearch(source, { ...settings, candidates: 1 }, observer())
    const full = await runUvPackSearch(source, settings, observer())
    const split = await runUvPackSearch(source, { ...settings, candidates: 6 }, observer())
    const resumed = await runUvPackSearch(source, { ...settings, candidates: 14 }, observer(), split.checkpoint)
    expect(full.checkpoint.completed).toBe(20)
    expect(resumed).toEqual(full)
    expect(full.checkpoint.best?.score[1]).toBeLessThan(quick.checkpoint.best!.score[1])
    expect(full.checkpoint.improvements.length).toBeGreaterThan(1)
    const { input } = prepareUvPack(source)
    const sequence = (seed: number) => [2, 3, 4, 5].map(index => searchUvPackPass(input, index, seed, () => false).placements)
    expect(sequence(settings.seed)).toEqual(sequence(settings.seed))
    expect(sequence(8)).not.toEqual(sequence(settings.seed))
    expect(() => JSON.stringify(full.checkpoint)).not.toThrow()
  })

  it('publishes only complete validated layouts and retains the latest checkpoint at a deadline', async () => {
    const source = { ...fixture([rect(320, 400, [800, 512]), rect(380, 200, [1472, 384])]), options }
    let now = 0
    const checkpoints: UvPackSearchUpdate[] = []
    const stopped = await runUvPackSearch(source, { ...settings, seconds: .01 }, {
      report: update => checkpoints.push(update), now: () => now, yieldControl: async () => { now += 20 },
    })
    expect(stopped.end).toBe('deadline')
    expect(stopped.checkpoint).toEqual(checkpoints[0].checkpoint)
    expect(stopped.checkpoint.completed).toBe(1)
    expect(stopped.checkpoint.best?.result.placements).toHaveLength(2)
    expect(stopped.checkpoint.best?.result.minimumGap?.pixels).toBeGreaterThanOrEqual(8)
    expect(source.topology.faces.get('f0')!.corners[0].uv).toEqual([800 / 4096, 512 / 4096])

    const timedOut = await runUvPackSearch(source, { ...settings, seconds: .01 }, {
      ...observer(), now: () => { now += 20; return now },
    })
    expect(timedOut).toMatchObject({ end: 'deadline', checkpoint: { completed: 0, attempts: 0 } })
    expect(timedOut.checkpoint.best).toBeUndefined()
    const impossible = await runUvPackSearch({ ...source, options: { ...options, region: [0, 0, .01, .01] } }, settings, observer())
    expect(impossible.checkpoint.completed).toBe(20)
    expect(impossible.checkpoint.best).toBeUndefined()
  })

  it('rejects stale settings, changed UV source and invalid saved placements', async () => {
    const source = { ...fixture([rect(320, 400, [800, 512]), rect(380, 200, [1472, 384])]), options }
    const { checkpoint } = await runUvPackSearch(source, { ...settings, candidates: 2 }, observer())
    const changed = { ...source, topology: applyPoints(source.topology, { p0: [.1, .1] }) }
    await expect(runUvPackSearch(changed, settings, observer(), checkpoint)).rejects.toThrow('different source')
    await expect(runUvPackSearch(source, { ...settings, seed: 74 }, observer(), checkpoint)).rejects.toThrow('different source')
    const best = { ...checkpoint.best!, placements: checkpoint.best!.placements.slice(1) }
    await expect(runUvPackSearch(source, settings, observer(), { ...checkpoint, best })).rejects.toThrow('checkpoint is invalid')
  })
})
