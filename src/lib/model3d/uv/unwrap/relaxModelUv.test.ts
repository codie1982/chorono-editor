import { describe, expect, it } from 'vitest'
import { buildUvTopology, uvEdgeId, type UvMeshFace } from '../uvTopology'
import type { UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import { relaxModelUv, type UvRelaxOptions } from './relaxModelUv'
import { extractUvEditRegions } from './uvDiskCharts'
import { planUvBrush, type UvBrushSettings } from './planUvBrush'
import { uvBrushFalloff } from './uvBrushStroke'

/** Build a mesh with one stable corner per face use and authored UVs. */
function mesh(positions: readonly UvPosition[], points: readonly UvPoint[], polygons: readonly (readonly number[])[]) {
  let id = 0
  const faces: UvMeshFace[] = polygons.map((face, i) => ({ id: `f${i}`, corners: face.map(vertex => ({
    id: `c${id++}`, vertexId: `v${vertex}`, position: positions[vertex],
  })) }))
  const topology = buildUvTopology(faces, { id: 'uv_test', set: 0, name: 'UV', points: Object.fromEntries(
    points.map((point, vertex) => [`p${vertex}`, point])) }, corner => `p${corner.vertexId.slice(1)}`)
  return { topology, faceIds: Array.from(topology.faces.keys()) }
}

const options: UvRelaxOptions = { goal: 'shape', strength: 1, iterations: 12, preserveBoundary: true }
const fan: UvPosition[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [.5, .5, 0]]
const disk = [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]]
const square: UvPoint[] = [[0, 0], [1, 0], [1, 1], [0, 1], [.8, .2]]

describe('local UV Relax', () => {
  it('reduces each Relax energy and changes only the distorted interior vertex', () => {
    const source = mesh(fan, square, disk)
    for (const goal of ['shape', 'angles', 'slim'] as const) {
      const result = relaxModelUv({ ...source, pins: { c0: { uv: [0, 0] } }, options: { ...options, goal } })
      expect(result.energyAfter).toBeLessThan(result.energyBefore * .0001)
      expect(Object.keys(result.corners).sort()).toEqual(['c11', 'c2', 'c5', 'c8'])
      expect(result.corners.c2[0]).toBeCloseTo(.5, 3)
      expect(result.corners.c2[1]).toBeCloseTo(.5, 3)
    }
    expect(source.topology.faces.get('f0')?.corners[2].uv).toEqual([.8, .2])
  })

  it.each(['shape', 'slim'] as const)('%s preserves hard pins and the selection border without fixed island boundaries', goal => {
    const source = mesh(fan, square, disk)
    const local = { ...source, faceIds: ['f0', 'f1'], options: { ...options, preserveBoundary: false, goal } }
    const result = relaxModelUv({ ...local, pins: { c0: { uv: [0, 0] } } })
    expect(Object.keys(result.corners)).toEqual(['c1', 'c3'])
    expect(result.energyAfter).toBeLessThan(result.energyBefore)
    expect(() => relaxModelUv({ ...local, pins: { c2: { uv: [.6, .2] } } })).toThrow('Apply the hard pin')
  })

  it.each(['shape', 'slim'] as const)('%s preserves an intentionally mirrored region and rejects a preexisting fold', goal => {
    const mirrored = mesh(fan, square.map(([u, v]) => [1 - u, v]), disk)
    const result = relaxModelUv({ ...mirrored, pins: {}, options: { ...options, goal } })
    expect(result.corners.c2[0]).toBeCloseTo(.5, 3)
    expect(result.corners.c2[1]).toBeCloseTo(.5, 3)
    expect(() => relaxModelUv({ ...mesh(fan, [...square.slice(0, 4), [1.25, .2]], disk), pins: {}, options: { ...options, goal } }))
      .toThrow('flip or collapse')
  })

  it('backtracks a full step that would fold a concave UV fan', () => {
    const source = mesh([...fan.slice(0, 4), [.6, .1, 0]], [[0, 0], [1, 0], [.1, .25], [0, 1], [.06, .065]], disk)
    const result = relaxModelUv({ ...source, pins: {}, options })
    expect(result.limited).toBe(true)
    expect(result.energyAfter).toBeLessThan(result.energyBefore)
    for (const face of Array.from(source.topology.faces.values())) {
      const [a, b, c] = face.corners.map(corner => result.corners[corner.id] ?? corner.uv)
      const signedArea = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      expect(signedArea).toBeGreaterThan(0)
    }
  })

  it.each(['shape', 'slim'] as const)('%s honors a physical density target in rectangular texels and scene metres', goal => {
    const source = mesh(fan.slice(0, 4), square.slice(0, 4), [[0, 1, 2, 3]])
    const world = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 100, -100, 0, 1]
    const result = relaxModelUv({ ...source, aspect: [1024, 512], world, pins: { c0: { uv: [0, 0] } },
      options: { ...options, density: 256, preserveBoundary: false, goal } })
    expect(result.density).toBeCloseTo(256, 4)
    expect(result.corners.c0).toBeUndefined()
    expect(result.energyAfter).toBeLessThan(result.energyBefore * 1e-8)
  })

  it('supports annular UV components and honors applied cuts instead of opening marked seams', () => {
    const positions = [...fan.slice(0, 4), [.3, .3, 0], [.7, .3, 0], [.7, .7, 0], [.3, .7, 0]] as UvPosition[]
    const { topology, faceIds } = mesh(positions, positions.map(([x, y]) => [x, y]), [
      [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
    ])
    const edge = uvEdgeId('v1', 'v5')
    const [ring] = extractUvEditRegions({ ...topology, seams: new Set([edge]) }, faceIds)
    expect(ring.vertices).toHaveLength(8)
    expect(ring.boundary.size).toBe(8)
    const [opened] = extractUvEditRegions({ ...topology, cuts: new Set([edge]) }, faceIds)
    expect(opened.vertices).toHaveLength(10)
    expect(relaxModelUv({ topology, faceIds, pins: {}, options }).corners).toEqual({})
  })
})

const brush: UvBrushSettings = { mode: 'unfold', radius: 300, falloff: 'linear', strength: 1, preserveBoundary: true }
const unitBrush = { resolution: [1024, 1024] as const, faceIds: [], pins: {} }

describe('Relax and Unfold atlas brush', () => {
  it('weights the entire stroke in rectangular texels with exact zero at its radius', () => {
    const samples: UvPoint[] = [[.25, .375], [.75, .375]]
    const linear = uvBrushFalloff(samples, [1024, 2048], 128, 'linear')
    const smooth = uvBrushFalloff(samples, [1024, 2048], 128, 'smooth')
    expect(linear([.5, .375])).toBe(1)
    expect(linear([.5, .390625])).toBe(.75)
    expect(linear([.21875, .375])).toBe(.75)
    expect(smooth([.5, .390625])).toBe(.84375)
    expect(smooth([.5, .4375])).toBe(0)
    expect(smooth([.5, .5])).toBe(0)
  })

  it('unfolds a distorted conformal fan, scales the move by falloff and preserves mirrored winding', () => {
    for (const mirrored of [false, true]) {
      const points: UvPoint[] = square.map(([u, v]) => [mirrored ? 1 - u : u, v])
      const { topology } = mesh(fan, points, disk)
      const start = points[4]
      const full = planUvBrush({ ...unitBrush, topology, settings: brush, samples: [start] })
      expect(Object.keys(full.points ?? {})).toEqual(['p4'])
      expect(full.points?.p4[0]).toBeCloseTo(.5, 10)
      expect(full.points?.p4[1]).toBeCloseTo(.5, 10)
      const half = planUvBrush({ ...unitBrush, topology, settings: brush, samples: [[start[0], start[1] + 150 / 1024]] })
      expect(half.points?.p4[0]).toBeCloseTo((start[0] + .5) / 2, 10)
      expect(half.points?.p4[1]).toBeCloseTo((start[1] + .5) / 2, 10)
      expect(Object.values(half.corners).every(uv => uv === half.points?.p4)).toBe(true)
    }
  })

  it('keeps hard pins, outside faces and other islands fixed even when the stroke crosses them', () => {
    const other = fan.map(([x, y, z]): UvPosition => [x + 2, y, z])
    const { topology } = mesh([...fan, ...other], [...square, ...square.map(([u, v]): UvPoint => [u + 1.125, v])],
      [...disk, ...disk.map(face => face.map(vertex => vertex + 5))])
    const settings: UvBrushSettings = { ...brush, mode: 'relax', radius: 512 }
    const samples = [square[4], [1.925, .2]] as const
    const local = planUvBrush({ ...unitBrush, topology, settings, samples })
    expect(local.island).toBe('i0')
    expect(Object.keys(local.points ?? {})).toEqual(['p4'])
    const preserveInterior = { c2: { uv: square[4] } }
    expect(() => planUvBrush({ ...unitBrush, topology, settings, samples, pins: preserveInterior })).toThrow('no movable UVs')
    expect(() => planUvBrush({ ...unitBrush, topology, settings, samples, faceIds: ['f0', 'f1'] })).toThrow('no movable UVs')
    expect(() => planUvBrush({ ...unitBrush, topology, settings, samples: [[1.0625, .5]] })).toThrow('eligible face')
  })
})
