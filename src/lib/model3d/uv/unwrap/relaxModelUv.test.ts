import { describe, expect, it } from 'vitest'
import { buildUvTopology, uvEdgeId, type UvMeshFace } from '../uvTopology'
import type { UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import { relaxModelUv, type UvRelaxOptions } from './relaxModelUv'
import { extractUvEditRegions } from './uvDiskCharts'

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
  it('reduces shape and angle energy and changes only the distorted interior vertex', () => {
    const source = mesh(fan, square, disk)
    for (const goal of ['shape', 'angles'] as const) {
      const result = relaxModelUv({ ...source, pins: { c0: { uv: [0, 0] } }, options: { ...options, goal } })
      expect(result.energyAfter).toBeLessThan(result.energyBefore * .0001)
      expect(Object.keys(result.corners).sort()).toEqual(['c11', 'c2', 'c5', 'c8'])
      expect(result.corners.c2[0]).toBeCloseTo(.5, 3)
      expect(result.corners.c2[1]).toBeCloseTo(.5, 3)
    }
    expect(source.topology.faces.get('f0')?.corners[2].uv).toEqual([.8, .2])
  })

  it('preserves hard pins and a selection border even with island boundaries released', () => {
    const source = mesh(fan, square, disk)
    const local = { ...source, faceIds: ['f0', 'f1'], options: { ...options, preserveBoundary: false } }
    const result = relaxModelUv({ ...local, pins: { c0: { uv: [0, 0] } } })
    expect(Object.keys(result.corners)).toEqual(['c1', 'c3'])
    expect(result.energyAfter).toBeLessThan(result.energyBefore)
    expect(() => relaxModelUv({ ...local, pins: { c2: { uv: [.6, .2] } } })).toThrow('Apply the hard pin')
  })

  it('preserves an intentionally mirrored region and rejects a preexisting fold', () => {
    const mirrored = mesh(fan, square.map(([u, v]) => [1 - u, v]), disk)
    const result = relaxModelUv({ ...mirrored, pins: {}, options })
    expect(result.corners.c2[0]).toBeCloseTo(.5, 3)
    expect(result.corners.c2[1]).toBeCloseTo(.5, 3)
    expect(() => relaxModelUv({ ...mesh(fan, [...square.slice(0, 4), [1.25, .2]], disk), pins: {}, options }))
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

  it('honors a physical density target with rectangular texels and a scene transform', () => {
    const source = mesh(fan.slice(0, 4), square.slice(0, 4), [[0, 1, 2, 3]])
    const world = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 100, -100, 0, 1]
    const result = relaxModelUv({ ...source, aspect: [1024, 512], world, pins: { c0: { uv: [0, 0] } },
      options: { ...options, density: 256, preserveBoundary: false } })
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
