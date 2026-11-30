import { describe, expect, it } from 'vitest'
import type { UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import { buildUvTopology, type UvMeshFace } from '../uvTopology'
import { inspectUvQuality } from './inspectUvQuality'
import { planUvDensity } from './planUvDensity'
import { setUvPackTile } from '../pack/uvPackingSource'

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as const
const nonuniform = [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1e12, -1e12, 2e12, 1] as const

/** Create stable topology for a series of independent planar fixtures.
 * Each rectangle pairs four source vertices and two triangle faces. */
function rectangles(patches: readonly { origin: UvPoint; uvSize: UvPoint; length: number }[]) {
  const faces: UvMeshFace[] = []
  const points: Record<string, UvPoint> = {}
  for (const [i, { origin: [u, v], uvSize: [w, h], length }] of Array.from(patches.entries())) {
    const uv: UvPoint[] = [[u, v], [u + w, v], [u + w, v + h], [u, v + h]]
    const x = i * 8
    const geometry: UvPosition[] = [[x, 0, 0], [x + length, 0, 0], [x + length, length, 0], [x, length, 0]]
    uv.forEach((value, vertex) => { points[`p${i * 4 + vertex}`] = value })
    for (const [j, triangle] of Array.from([[0, 1, 2], [0, 2, 3]].entries())) faces.push({
      id: `f${i * 2 + j}`, corners: triangle.map((vertex, k) => ({
        id: `c${i * 6 + j * 3 + k}`, vertexId: `v${i * 4 + vertex}`, position: geometry[vertex],
      })),
    })
  }
  return { faces, points }
}
const createTopology = (fixture: ReturnType<typeof rectangles>) =>
  buildUvTopology(fixture.faces, { id: 'uv_test', name: 'UV', set: 0, points: fixture.points }, corner => `p${corner.vertexId.slice(1)}`)
const square = { origin: [.375, .375], uvSize: [.25, .25], length: 1 } as const
const analysis = { faceIds: [], resolution: [1024, 1024] as const, world: identity, anisotropyLimit: 1.1 }

describe('UV measurements and physical scale', () => {
  it('measures heterogeneous UDIM tiles in their own texels and labels incomplete metrics', () => {
    const source = rectangles([square, { ...square, origin: [1.25, .25], uvSize: [.125, .5] },
      { ...square, origin: [2.25, .25] }, { ...square, origin: [.875, .125] }])
    const topology = createTopology(source)
    const packing = setUvPackTile(undefined, 1002, [2048, 512])
    const result = inspectUvQuality({ ...analysis, topology, packing })
    expect(result.islands.map(item => item.density)).toEqual([256, 256, undefined, undefined])
    expect(result.totals.pixelArea).toBe(131072)
    expect(result.totals.incompletePixels).toBe(true)
    expect(result.faces.find(face => face.id === 'f4')?.issues).toContain('unconfigured UDIM tile')
    expect(result.faces.find(face => face.id === 'f6')?.issues).toContain('triangle crosses a UDIM boundary')
  })

  it('measures an isotropic world patch in rectangular texels analytically', () => {
    const source = rectangles([{ origin: [.25, .375], uvSize: [.25, .125], length: 2 }])
    const quality = inspectUvQuality({ ...analysis, topology: createTopology(source), resolution: [1024, 2048], targetDensity: 128 })
    expect(quality.units).toBe('metres')
    expect(quality.totals).toEqual({ surfaceArea: 4, uvArea: .03125, pixelArea: 65536, density: 128 })
    expect(quality.anisotropy).toEqual({ median: 1, p95: 1, max: 1, aboveLimit: 0 })
    expect(quality.areaDistortion).toEqual({ median: 1, p95: 1, max: 1 })
    expect(quality.faces.map(face => [face.areaRatio, face.minimumSignedUvArea])).toEqual([[1, .015625], [1, .015625]])
  })

  it('uses nonuniform world scales and distinguishes unknown physical units', () => {
    const topology = createTopology(rectangles([square]))
    const world = inspectUvQuality({ ...analysis, topology, world: nonuniform })
    expect(world.totals.surfaceArea).toBe(2)
    expect(world.totals.pixelArea).toBe(65536)
    expect(world.totals.density).toBeCloseTo(256 / Math.sqrt(2), 10)
    expect(world.anisotropy?.max).toBeCloseTo(2, 10)
    expect(world.anisotropy?.aboveLimit).toBe(2)
    const local = inspectUvQuality({ ...analysis, topology, world: undefined })
    expect(local.units).toBe('local')
    expect(local.totals.density).toBe(256)
    const normalized = inspectUvQuality({ ...analysis, topology, world: nonuniform, physical: false })
    expect(normalized.units).toBe('normalized')
    expect(normalized.totals.surfaceArea).toBe(2)
    expect(() => inspectUvQuality({ ...analysis, topology, physical: false, targetDensity: 256 })).toThrow('world transform')
  })

  it('computes interior overlap face pairs, including unselected obstacles, while excluding edge contact', () => {
    const source = rectangles([square, square, { ...square, origin: [.625, .375] }])
    const result = inspectUvQuality({ ...analysis, topology: createTopology(source), faceIds: ['f0'] })
    expect(result.overlap).toEqual({ pairs: [{ a: 'f0', b: 'f2', area: .03125 }], faceIds: ['f0', 'f2'], complete: true, area: .03125 })
    expect(result.faces.map(face => face.id)).toEqual(['f0'])
    expect(result.islands[0].faces).toBe(2)
    expect(result.totals.uvArea).toBe(.03125)
  })

  it('keeps intentional mirrors separate from folded and geometrically collapsed UV faces', () => {
    const { faces, points } = rectangles([square])
    const mirrored = Object.fromEntries(Object.entries(points).map(([id, [u, v]]) => [id, [1 - u, v]])) as Record<string, UvPoint>
    mirrored.p1 = [.8, .375]
    const topology = buildUvTopology(faces, { id: 'uv_test', name: 'UV', set: 0, points: mirrored, winding: { f0: -1, f1: -1 } },
      corner => `p${corner.vertexId.slice(1)}`)
    const result = inspectUvQuality({ ...analysis, topology })
    expect(result.faces.find(face => face.id === 'f0')?.issues).toContain('folded UV')
    expect(result.faces.find(face => face.id === 'f1')?.mirrored).toBe(true)
    expect(result.faces.find(face => face.id === 'f0')?.minimumSignedUvArea).toBeLessThan(0)
  })

  it('quadruples pixel area when target density doubles while honoring the hard pivot', () => {
    const source = rectangles([square]), topology = createTopology(source)
    const before = inspectUvQuality({ ...analysis, topology, world: nonuniform })
    const target = before.totals.density! * 2
    const edit = planUvDensity({ topology, islands: ['i0'], world: nonuniform,
      resolution: [1024, 1024], method: { kind: 'target', target }, pins: { c0: { uv: source.points.p0 } } })
    expect(edit.points?.p0).toBeUndefined()
    expect(edit.points?.p2).toEqual([.875, .875])
    const after = inspectUvQuality({ ...analysis, world: nonuniform, topology: createTopology({ ...source, points: { ...source.points, ...edit.points } }) })
    expect(after.totals.pixelArea).toBe(before.totals.pixelArea * 4)
    expect(after.totals.density).toBe(target)
    expect(after.anisotropy?.max).toBe(before.anisotropy?.max)
    expect(edit.islands).toEqual([{ id: 'i0', before: target / 2, after: target, locked: false }])
    expect(source.points.p2).toEqual([.625, .625])
  })

  it('equalizes only movable islands and uses explicit areas or equal importance', () => {
    const source = rectangles([
      { origin: [.1, .1], uvSize: [.1, .1], length: 1 },
      { origin: [.45, .1], uvSize: [.3, .3], length: 2 },
      { origin: [.8, .7], uvSize: [.08, .08], length: 1 },
    ])
    const topology = createTopology(source)
    const request = { topology, islands: ['i0', 'i2', 'i4'], world: identity, resolution: [1000, 1000] as const,
      pins: { c12: { uv: source.points.p8 }, c13: { uv: source.points.p9 } } }
    const byArea = planUvDensity({ ...request, method: { kind: 'equalize', weight: 'area' } })
    expect(byArea.target).toBeCloseTo(Math.sqrt((100 ** 2 + 4 * 150 ** 2) / 5), 12)
    expect(byArea.islands[2].locked).toBe(true)
    expect(byArea.points?.p8).toBeUndefined()
    const equal = planUvDensity({ ...request, method: { kind: 'equalize', weight: 'island' } })
    expect(equal.target).toBeCloseTo(Math.sqrt((100 ** 2 + 150 ** 2) / 2), 12)
    const total = inspectUvQuality({ ...analysis, topology, resolution: request.resolution }).totals.pixelArea
    const resized = inspectUvQuality({ ...analysis, topology: createTopology({ ...source, points: { ...source.points, ...byArea.points } }), resolution: request.resolution })
    expect(resized.totals.pixelArea).toBeCloseTo(total, 8)
    expect(() => planUvDensity({ ...request, method: { kind: 'target', target: 81 } })).toThrow('cannot scale')
  })
})
