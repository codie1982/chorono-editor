import { describe, expect, it } from 'vitest'
import { primitiveMeshSnapshot } from '../../modeling/poly/meshSnapshot'
import { primitiveUvProjectionFaces } from '../primitiveUvChannels'
import { buildUvTopology, uvEdgeId, type UvMeshFace } from '../uvTopology'
import type { UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import { extractUvDiskCharts } from './uvDiskCharts'
import { PreparedUvUnwrap, unwrapModelUv } from './unwrapModelUv'
import { uvLivePinHandles } from './uvLivePinHandles'
import { moveUvPinTargets } from './liveUvUnwrapProtocol'
import { validateUnwrappedUv } from '../validateUvLayout'
import { inspectUvQuality } from '../quality/inspectUvQuality'
import { solveAbfAngles } from './solveAbfAngles'
import { firstUvCollapse } from './uvStepLimit'

const positions: readonly UvPosition[] = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0]]
const points: readonly UvPoint[] = [[0, 0], [1, .1], [1, 1], [.2, .75]]

/** Build numbered face-corner fixtures with source mesh vertex ownership. */
function meshFaces(positions: readonly UvPosition[], polygons: readonly (readonly number[])[]): UvMeshFace[] {
  let corner = 0
  return polygons.map((indices, face) => ({
    id: `f${face}`,
    corners: indices.map(index => ({ id: `c${corner++}`, vertexId: `v${index}`, position: positions[index] })),
  }))
}

/** Build the same mesh-local selection graph used by the editor. */
function topology(mesh: readonly UvMeshFace[], seams: readonly string[] = []) {
  const source = Object.fromEntries(mesh.flatMap(face => face.corners.map(corner =>
    [corner.id, points[Number(corner.vertexId.slice(1))] ?? [0, 0]])))
  return buildUvTopology(mesh, { id: 'uv_test', set: 0, name: 'UV0', points: source, seams }, corner => corner.id)
}

describe('pinned LSCM unwrap', () => {
  it('matches the affine reference of a planar quad in rectangular texels', () => {
    const source = topology(meshFaces(positions, [[0, 1, 2, 3]]))
    const result = unwrapModelUv({
      topology: source, faceIds: ['f0'], autoCut: false, aspect: [2048, 1024],
      pins: { c0: { uv: [.125, .25] }, c1: { uv: [.625, .25] } },
    })
    expect(result.chartCount).toBe(1)
    expect(result.corners.c0).toEqual([.125, .25])
    expect(result.corners.c1).toEqual([.625, .25])
    expect(result.corners.c2[0]).toBeCloseTo(.625, 9)
    expect(result.corners.c2[1]).toBeCloseTo(.75, 9)
    expect(result.corners.c3[0]).toBeCloseTo(.125, 9)
    expect(result.corners.c3[1]).toBeCloseTo(.75, 9)
    expect(source.faces.get('f0')?.corners[2].uv).toEqual([1, 1])
  })

  it('rejects coincident hard pins and incompatible targets within a welded chart vertex', () => {
    const source = topology(meshFaces(positions, [[0, 1, 2], [0, 2, 3]]))
    const args = { topology: source, faceIds: ['f0', 'f1'], autoCut: false }
    expect(() => unwrapModelUv({ ...args, pins: { c0: { uv: [0, 0] }, c1: { uv: [0, 0] } } })).toThrow('coincident hard pins')
    expect(() => unwrapModelUv({ ...args, pins: { c0: { uv: [0, 0] }, c3: { uv: [.1, 0] } } })).toThrow('Conflicting hard pins')
  })

  it('uses weighted targets without moving exact pins', () => {
    const source = topology(meshFaces(positions, [[0, 1, 2, 3]]))
    const result = unwrapModelUv({ topology: source, faceIds: ['f0'], autoCut: false,
      pins: { c0: { uv: [0, 0] }, c1: { uv: [1, 0] }, c2: { uv: [1, .9], weight: 1 } } })
    expect(result.corners.c0).toEqual([0, 0])
    expect(result.corners.c1).toEqual([1, 0])
    expect(result.corners.c2[1]).toBeGreaterThan(.5)
    expect(result.corners.c2[1]).toBeLessThan(.9)
  })

  it('separates marked chart edges and emits only selected corners', () => {
    const source = topology(meshFaces(positions, [[0, 1, 2], [0, 2, 3]]), [uvEdgeId('v0', 'v2')])
    const both = unwrapModelUv({ topology: source, faceIds: ['f0', 'f1'], autoCut: false, pins: {} })
    expect(both.cuts).toEqual(['v0_v2'])
    expect(both.chartCount).toBe(2)
    const one = unwrapModelUv({ topology: source, faceIds: ['f1'], autoCut: false, pins: {} })
    expect(Object.keys(one.corners)).toEqual(['c3', 'c4', 'c5'])
    expect(one.cuts).toEqual([])
  })

  it('proposes a disk boundary on a closed box before Apply', () => {
    const source = topology(primitiveUvProjectionFaces(primitiveMeshSnapshot({ kind: 'box', width: 1, height: 1, depth: 1 })))
    const request = { topology: source, faceIds: Array.from(source.faces.keys()), pins: {} }
    expect(() => unwrapModelUv({ ...request, autoCut: false })).toThrow('requires a disk boundary')
    const opened = unwrapModelUv({ ...request, autoCut: true })
    expect(opened.chartCount).toBe(1)
    expect(opened.cuts).toHaveLength(7)
    expect(Object.keys(opened.corners)).toHaveLength(24)
    expect(source.cuts.size).toBe(0)
  })

  it('opens a closed torus with proposed cuts and recovers from overlapping LSCM', () => {
    const rings = 8, sides = 6, vertices: UvPosition[] = [], polygons: number[][] = []
    const id = (i: number, j: number) => (i % rings) * sides + j % sides
    for (let i = 0; i < rings; i++) for (let j = 0; j < sides; j++) {
      const u = i * 2 * Math.PI / rings, v = j * 2 * Math.PI / sides
      vertices.push([(2 + .5 * Math.cos(v)) * Math.cos(u), (2 + .5 * Math.cos(v)) * Math.sin(u), .5 * Math.sin(v)])
      polygons.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)])
    }
    const source = topology(meshFaces(vertices, polygons))
    expect(() => extractUvDiskCharts(source, Array.from(source.faces.keys()), false)).toThrow('disk boundary')
    const result = extractUvDiskCharts(source, Array.from(source.faces.keys()), true)
    expect(result.charts).toHaveLength(1)
    expect(result.charts[0].boundary.length).toBeGreaterThan(3)
    expect(result.cuts.length).toBeGreaterThan(0)
    const options = { topology: source, faceIds: Array.from(source.faces.keys()), autoCut: true, pins: {} }
    expect(() => unwrapModelUv({ ...options, method: 'lscm' })).toThrow('would overlap')
    const opened = unwrapModelUv(options)
    expect(opened.convexCharts).toBe(1)
    expect(opened).toEqual(unwrapModelUv({ ...options, method: 'convex' }))
    expect(opened.cuts).toEqual(result.cuts)
    expect(Object.keys(opened.corners)).toHaveLength(rings * sides * 4)
    for (const method of ['arap', 'slim'] as const) {
      const refined = unwrapModelUv({ ...options, method })
      expect(refined.cuts).toEqual(opened.cuts)
      expect(Object.keys(refined.corners)).toHaveLength(Object.keys(opened.corners).length)
      expect(refined.corners).not.toEqual(opened.corners)
    }
  })

  it('keeps hard and soft pins in the convex square-texel solve', () => {
    const center: UvPosition = [1, .5, .6]
    const source = topology(meshFaces([...positions, center], [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]]))
    const request = { topology: source, faceIds: Array.from(source.faces.keys()), method: 'convex' as const,
      autoCut: false, aspect: [2048, 1024] as const, pins: { c0: { uv: [.2, .2] as const }, c4: { uv: [.8, .6] as const } } }
    const result = unwrapModelUv(request)
    expect(result.convexCharts).toBe(1)
    expect(result.corners.c0).toEqual([.2, .2])
    expect(result.corners.c4).toEqual([.8, .6])
    expect(result.corners.c2).toEqual(result.corners.c5)
    const weighted = unwrapModelUv({ ...request, pins: { ...request.pins, c2: { uv: [.51, .4], weight: 2 } } })
    expect(weighted.corners.c0).toEqual(result.corners.c0)
    expect(weighted.corners.c4).toEqual(result.corners.c4)
    expect(weighted.corners.c2[0]).toBeGreaterThan(result.corners.c2[0])
    expect(weighted.corners.c2[0]).toBeLessThan(.51)
  })

  it('diagnoses a bow tie in the source rather than welding its disconnected fans', () => {
    const source = topology(meshFaces([...positions, [-1, 0, 0], [0, -1, 0]], [[0, 1, 2], [0, 4, 5]]))
    expect(() => extractUvDiskCharts(source, ['f0'], true)).toThrow('bow tie')
  })

  it('reuses the checked layout and keeps exact targets when a live pin moves', () => {
    const source = topology(meshFaces(positions, [[0, 1, 2, 3]]))
    const prepared = new PreparedUvUnwrap({ topology: source, faceIds: ['f0'], autoCut: false })
    const pins = { c0: { uv: [.125, .25] as const }, c1: { uv: [.625, .25] as const } }
    const first = prepared.solve(pins, 'final')
    expect(first.iterations).toBeGreaterThan(0)
    expect(prepared.solve(pins, 'interactive').iterations).toBe(0)
    expect(() => prepared.solve(moveUvPinTargets(pins, ['c0'], [.625, .25]), 'interactive')).toThrow('coincident')
    expect(prepared.solve(pins, 'interactive').iterations).toBe(0)
    const next = prepared.solve(moveUvPinTargets(pins, ['c0'], [.25, .25]), 'final')
    expect(next.corners.c0).toEqual([.25, .25])
    expect(next.corners.c1).toEqual(first.corners.c1)
    expect(next.corners.c2[1]).toBeCloseTo(.4375, 9)
    expect(next.converged).toBe(true)
  })

  it('groups pinned corner copies across a joined UV vertex and respects a seam', () => {
    const faces = meshFaces(positions, [[0, 1, 2], [0, 2, 3]])
    const pins = { c0: { uv: [0, 0] as const }, c3: { uv: [0, 0] as const } }
    const joined = uvLivePinHandles(topology(faces), pins)
    expect(joined).toHaveLength(1)
    expect(joined[0].pinIds).toEqual(['c0', 'c3'])
    expect(joined[0].faceIds).toEqual(['f0', 'f1'])
    const split = uvLivePinHandles(topology(faces, ['v0_v2']), pins)
    expect(split.map(handle => handle.pinIds)).toEqual([['c0'], ['c3']])
  })

  it('rejects global overlaps and flipped triangles while allowing shared edges', () => {
    const a = { faceId: 'f0', uv: [[0, 0], [1, 0], [1, 1]] as const }
    const b = { faceId: 'f1', uv: [[0, 0], [1, 1], [0, 1]] as const }
    expect(() => validateUnwrappedUv([a, b])).not.toThrow()
    expect(() => validateUnwrappedUv([a, { ...a, faceId: 'other' }])).toThrow('overlap')
    expect(() => validateUnwrappedUv([{ ...a, uv: [a.uv[0], a.uv[2], a.uv[1]] }])).toThrow('flip or collapse')
  })
})


/** One curved disk with alternating diagonals and a welded square source UV. */
function curvedUvDisk() {
  const size = 6, vertices: UvPosition[] = [], triangles: number[][] = []
  for (let j = 0; j <= size; j++) for (let i = 0; i <= size; i++) {
    const x = i * 2 / size - 1, y = j * 2 / size - 1
    vertices.push([x, y, 1.2 * (x * x + .72 * y * y + .32 * x * y) + .12 * x])
    if (i === size || j === size) continue
    const a = j * (size + 1) + i, b = a + 1, d = a + size + 1, c = d + 1
    triangles.push(...((i + j) % 2 ? [[a, b, d], [b, c, d]] : [[a, b, c], [a, c, d]]))
  }
  const mesh = meshFaces(vertices, triangles)
  return (solved?: Readonly<Record<string, UvPoint>>) => {
    const samples = Object.fromEntries(mesh.flatMap(face => face.corners.map(corner => {
      const [x, y] = corner.position
      return [corner.vertexId, solved?.[corner.id] ?? ([(x + 1) / 2, (y + 1) / 2] as const)]
    })))
    return buildUvTopology(mesh, { id: 'uv_test', set: 0, name: 'UV0', points: samples }, corner => corner.vertexId)
  }
}

describe('P5 unwrap profiles', () => {
  it.each(['abf++', 'arap', 'slim'] as const)('%s reconstructs a developable chart in rectangular texels with exact and weighted pins', method => {
    const source = topology(meshFaces(positions, [[0, 1, 2, 3]]))
    const request = { topology: source, faceIds: ['f0'], autoCut: false, aspect: [2048, 1024] as const, method }
    const pins = { c0: { uv: [.125, .25] as const }, c1: { uv: [.625, .25] as const } }
    const result = unwrapModelUv({ ...request, pins })
    expect(result.corners.c0).toEqual(pins.c0.uv)
    expect(result.corners.c1).toEqual(pins.c1.uv)
    expect(result.corners.c2[0]).toBeCloseTo(.625, 9)
    expect(result.corners.c2[1]).toBeCloseTo(.75, 9)
    const weighted = unwrapModelUv({ ...request, pins: { ...pins, c2: { uv: [.625, .9], weight: 1 } } })
    expect(weighted.corners.c0).toEqual(pins.c0.uv)
    expect(weighted.corners.c1).toEqual(pins.c1.uv)
    expect(weighted.corners.c2[1]).toBeGreaterThan(.75)
    expect(weighted.corners.c2[1]).toBeLessThan(.9)
    expect(source.faces.get('f0')?.corners[2].uv).toEqual([1, 1])
  })

  it('closes angle and length constraints on a curved disk and limits high-percentile distortion', () => {
    const read = curvedUvDisk()
    const source = read(), faceIds = Array.from(source.faces.keys())
    const [chart] = extractUvDiskCharts(source, faceIds, false).charts
    const { angles, iterations } = solveAbfAngles(chart)
    expect(iterations).toBeGreaterThan(0)
    const sums = new Float64Array(chart.vertices.length), sineRatios = new Float64Array(chart.vertices.length)
    chart.triangles.forEach(({ indices }, triangle) => {
      const start = 3 * triangle
      expect(angles[start] + angles[start + 1] + angles[start + 2]).toBeCloseTo(Math.PI, 10)
      indices.forEach((vertex, corner) => {
        sums[vertex] += angles[start + corner]
        sineRatios[vertex] += Math.log(Math.sin(angles[start + (corner + 1) % 3]) / Math.sin(angles[start + (corner + 2) % 3]))
      })
    })
    const boundary = new Set(chart.boundary)
    sums.forEach((angle, vertex) => {
      if (boundary.has(vertex)) return
      expect(angle).toBeCloseTo(2 * Math.PI, 8)
      expect(sineRatios[vertex]).toBeCloseTo(0, 8)
    })
    const request = { topology: source, faceIds, autoCut: false, pins: {} }
    const lscm = unwrapModelUv({ ...request, method: 'lscm' })
    const abf = unwrapModelUv({ ...request, method: 'abf++' })
    expect(abf.cuts).toEqual(lscm.cuts)
    expect(abf.convexCharts).toBe(0)
    const report = (result: typeof abf) => inspectUvQuality({
      topology: read(result.corners), faceIds, resolution: [1024, 1024], anisotropyLimit: 1.2,
    })
    const before = report(lscm), after = report(abf)
    expect(after.overlap).toMatchObject({ complete: true, pairs: [] })
    expect(after.faces.every(face => !face.issues.length)).toBe(true)
    expect(after.anisotropy!.p95).toBeLessThan(before.anisotropy!.p95)
  })

  it('SLIM detects the first collapse even when the proposed endpoint has positive winding', () => {
    const start = [1, 0, 0, 1] as const
    expect(firstUvCollapse(start, [-1, 0, 0, -1])).toBe(.5)
    expect(firstUvCollapse(start, [-3, 0, 0, -1])).toBe(.25)
    expect(firstUvCollapse(start, [-1, 0, 0, 1])).toBe(.5)
    expect(firstUvCollapse([-1, 0, 0, 1], [1, 0, 0, 1])).toBe(.5)
    expect(firstUvCollapse(start, [2, 0, 0, 2])).toBe(Infinity)
  })

  it.each(['arap', 'slim'] as const)('%s reduces high-percentile area distortion without new seams or invalid triangles', method => {
    const read = curvedUvDisk()
    const source = read(), faceIds = Array.from(source.faces.keys())
    const request = { topology: source, faceIds, autoCut: false, pins: {} }
    const lscm = unwrapModelUv({ ...request, method: 'lscm' })
    const refined = unwrapModelUv({ ...request, method })
    const report = (result: typeof refined) => inspectUvQuality({
      topology: read(result.corners), faceIds, resolution: [1024, 1024], anisotropyLimit: 1.2,
    })
    const before = report(lscm), after = report(refined)
    expect(refined.iterations).toBeGreaterThan(lscm.iterations)
    expect(refined.cuts).toEqual(lscm.cuts)
    expect(refined.chartCount).toBe(1)
    expect(after.overlap).toMatchObject({ complete: true, pairs: [] })
    expect(after.faces.every(face => !face.issues.length)).toBe(true)
    expect(after.areaDistortion!.p95).toBeLessThan(before.areaDistortion!.p95)
  })
})
