import { describe, expect, it } from 'vitest'
import type { UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import { buildUvTopology, type UvMeshFace } from '../uvTopology'
import { inspectUvWinding } from '../uvWinding'
import { planUvTransform } from './planUvTransform'
import { uvAffineDrag } from './uvAffine'

const rectangle: readonly UvPoint[] = [[.25, .25], [.75, .25], [.75, .75], [.25, .75]]

/** One authored coordinate per source vertex. Face corners and render order
 * remain stable while the tests re-evaluate detached edits. */
function mesh(polygons: readonly (readonly number[])[], coordinates: readonly UvPoint[]) {
  let offset = 0
  const faces: UvMeshFace[] = polygons.map((vertices, f) => ({
    id: `f${f}`, corners: vertices.map(vertex => ({
      id: `c${offset++}`, vertexId: `v${vertex}`, position: [...coordinates[vertex], 0] as UvPosition,
    })),
  }))
  const points = Object.fromEntries(coordinates.map((point, id) => [`p${id}`, point]))
  return { faces, channel: { id: 'uv_test', set: 0, name: 'UV0', points } }
}
const topologyFor = ({ faces, channel }: ReturnType<typeof mesh>) =>
  buildUvTopology(faces, channel, corner => `p${corner.vertexId.slice(1)}`)
const island = { mode: 'island', ids: ['i0'] } as const
const affine = { pivot: 'bounds', units: 'texels', scale: [1, 1], offset: [0, 0], angle: 90 } as const
const rectangleMesh = () => mesh([[0, 1, 2], [0, 2, 3]], rectangle)

describe('UV transform, winding and snap', () => {
  it('preserves the rectangular texture shape during a 90-degree pixel rotation', () => {
    const source = topologyFor(rectangleMesh())
    const request = { topology: source, scope: island, pins: {}, resolution: [2048, 4096] as const }
    const result = planUvTransform({ ...request, operation: { kind: 'affine', options: affine } })
    expect(result.pointCount).toBe(4)
    expect(result.points?.p0[0]).toBeCloseTo(1, 12)
    expect(result.points?.p0[1]).toBeCloseTo(.375, 12)
    expect(result.points?.p1[1]).toBeCloseTo(.625, 12)
    expect(result.points?.p2[0]).toBeCloseTo(0, 12)
    expect(result.corners.c0).toEqual(result.corners.c3)
    expect(source.faces.get('f0')?.corners[0].uv).toEqual(rectangle[0])
    const uv = planUvTransform({ ...request, operation: { kind: 'affine', options: { ...affine, units: 'uv' } } })
    expect(uv.points?.p0[0]).toBeCloseTo(.75, 12)
    expect(uv.points?.p0[1]).toBeCloseTo(.25, 12)
  })

  it('applies a numeric pivot, positive scale and translation, with exact pin protection', () => {
    const request = { topology: topologyFor(rectangleMesh()), scope: island, pins: {}, resolution: [100, 200] as const }
    const options = { ...affine, pivot: [.25, .25] as const, angle: 0, scale: [.5, .5] as const, offset: [10, -20] as const }
    const result = planUvTransform({ ...request, operation: { kind: 'affine', options } })
    expect(result.points?.p0).toEqual([.35, .15])
    expect(result.points?.p2).toEqual([.6, .4])
    expect(() => planUvTransform({ ...request, pins: { c0: { uv: [.25, .25] } }, operation: { kind: 'affine', options } }))
      .toThrow('hard pin')
    expect(() => planUvTransform({ ...request, operation: { kind: 'affine', options: { ...options, scale: [0, 1] } } }))
      .toThrow('positive scale')
  })

  it('records deliberate winding and distinguishes a subsequent local fold', () => {
    const { faces, channel } = rectangleMesh()
    const request = { topology: topologyFor({ faces, channel }), scope: island, pins: {}, resolution: [2048, 4096] as const }
    const mirror = { kind: 'mirror', axis: 'u', pivot: 'bounds' } as const
    const result = planUvTransform({ ...request, operation: mirror })
    expect(result.winding).toEqual({ f0: -1, f1: -1 })
    const edited = { ...channel, points: { ...channel.points, ...result.points }, winding: result.winding as { f0: -1; f1: -1 } }
    const read = (points: typeof edited.points) => buildUvTopology(faces, { ...edited, points }, corner => `p${corner.vertexId.slice(1)}`)
    const mirrored = read(edited.points)
    expect(inspectUvWinding(mirrored)).toEqual({ mirrored: ['f0', 'f1'], folded: [], collapsed: [] })
    expect(planUvTransform({ ...request, topology: mirrored, operation: mirror }).winding).toEqual({ f0: 1, f1: 1 })
    const bad = inspectUvWinding(read({ ...edited.points, p1: [.85, .25] }))
    expect(bad).toEqual({ mirrored: ['f1'], folded: ['f0'], collapsed: [] })
    expect(() => planUvTransform({ ...request, scope: { mode: 'face', ids: ['f0'] }, operation: mirror })).toThrow('complete UV islands')
  })

  it('aligns an open edge chain, preserves endpoints and rejects a branch', () => {
    const chain: readonly UvPoint[] = [[0, 0], [.35, .1], [1, 0], [.5, .8]]
    const request = { topology: topologyFor(mesh([[0, 1, 3], [1, 2, 3]], chain)), pins: {}, resolution: [1024, 2048] as const }
    const scope = { mode: 'edge', ids: ['v0_v1', 'v1_v2'] } as const
    const operation = { kind: 'align', options: { direction: 'u', keepEnds: true, spacing: 'equal' } } as const
    const result = planUvTransform({ ...request, scope, operation })
    expect(result.points).toEqual({ p1: [.5, 0] })
    expect(result.corners).toEqual({ c1: [.5, 0], c3: [.5, 0] })
    const relative = planUvTransform({ ...request, scope, operation: { ...operation, options: { ...operation.options, spacing: 'relative' } } })
    const first = Math.hypot(.35, .2), second = Math.hypot(.65, .2)
    expect(relative.points?.p1[0]).toBeCloseTo(first / (first + second), 12)
    expect(() => planUvTransform({ ...request, scope: { ...scope, ids: [...scope.ids, 'v1_v3'] }, operation })).toThrow('no branches')
  })

  it('snaps independently to pixel edges or centers in the selected rectangular tile', () => {
    const corners: readonly UvPoint[] = [[2.15, -.8875], [2.8, -.9], [2.2, -.35]]
    const request = { topology: topologyFor(mesh([[0, 1, 2]], corners)), pins: {}, resolution: [8, 16] as const,
      scope: { mode: 'point', ids: ['p0'] } as const }
    const options = { tile: [2, -1], reach: 1, divisions: 4, lockTile: true } as const
    const snap = (target: 'pixel-edge' | 'texel-center' | 'grid') => planUvTransform({ ...request, operation: { kind: 'snap', options: { ...options, target } } })
    expect(snap('pixel-edge').points?.p0).toEqual([2 + 1 / 8, -1 + 2 / 16])
    expect(snap('texel-center').points?.p0).toEqual([2 + 1.5 / 8, -1 + 1.5 / 16])
    expect(() => snap('grid')).toThrow('reach')
    expect(() => planUvTransform({ ...request, operation: { kind: 'snap', options: { ...options, target: 'pixel-edge', tile: [0, 0] } } }))
      .toThrow('locked tile')
  })

  it('finds the closest other UV segment or point without welding ownership', () => {
    const coordinates: readonly UvPoint[] = [[.1, .1], [.35, .1], [.4, .3], [.5, .15], [.65, .15], [.5, .45]]
    const request = { topology: topologyFor(mesh([[0, 1, 2], [3, 4, 5]], coordinates)), pins: {},
      resolution: [100, 100] as const, scope: { mode: 'point', ids: ['p2'] } as const }
    const options = { tile: [0, 0], lockTile: true, divisions: 4, reach: 20 } as const
    const edge = planUvTransform({ ...request, operation: { kind: 'snap', options: { ...options, target: 'edge' } } })
    const point = planUvTransform({ ...request, operation: { kind: 'snap', options: { ...options, target: 'point' } } })
    expect(edge.points?.p2).toEqual([.5, .3])
    expect(point.points?.p2).toEqual([.5, .15])
    expect(edge.join).toBeUndefined()
  })

  it('rejects a mirror that would overlap an untouched island', () => {
    const coordinates: readonly UvPoint[] = [[.1, .1], [.35, .1], [.1, .35], [.65, .1], [.9, .1], [.9, .35]]
    const request = { topology: topologyFor(mesh([[0, 1, 2], [3, 4, 5]], coordinates)), pins: {},
      resolution: [100, 100] as const, scope: island }
    expect(() => planUvTransform({ ...request, operation: { kind: 'mirror', pivot: [.5, .5], axis: 'u' } })).toThrow('overlap')
  })

  it('moves a projected face during staged overlap repair and rejects a new intersecting pair', () => {
    const triangle: readonly UvPoint[] = [[.1, .1], [.35, .1], [.1, .35]]
    const coordinates: readonly UvPoint[] = [...triangle, ...triangle, [.7, .1], [.95, .1], [.7, .35]]
    const request = { topology: topologyFor(mesh([[0, 1, 2], [3, 4, 5], [6, 7, 8]], coordinates)),
      pins: {}, resolution: [1024, 1024] as const, scope: { mode: 'face', ids: ['f0'] } as const }
    const move = (du: number) => planUvTransform({ ...request, operation: {
      kind: 'affine', options: uvAffineDrag('move', 'u', [0, 0], [0, 0], [du, .5]),
    } })
    expect(Object.keys(move(.125).corners)).toEqual(['c0', 'c1', 'c2'])
    expect(move(.125).points?.p0).toEqual([.225, .1])
    expect(Object.keys(move(.3).points!)).toEqual(['p0', 'p1', 'p2'])
    expect(() => move(.625)).toThrow(/f2.*f0.*overlap/)
  })

  it('constrains move and scale to the handle axes, with a positive scale through the pivot', () => {
    const center: UvPoint = [.5, .5]
    expect(uvAffineDrag('move', 'v', center, [.5, .75], [.75, .875]).offset).toEqual([0, .125])
    expect(uvAffineDrag('rotate', 'both', center, [.75, .5], [.5, .75]).angle).toBe(90)
    expect(uvAffineDrag('rotate', 'both', center, [.75, .5], [.5, .625], [1024, 2048])).toMatchObject({
      angle: 90, units: 'texels',
    })
    expect(uvAffineDrag('scale', 'u', center, [.75, .5], [.625, .75]).scale).toEqual([.5, 1])
    expect(uvAffineDrag('scale', 'both', center, [.75, .75], [.625, .625]).scale).toEqual([.5, .5])
    expect(uvAffineDrag('scale', 'v', center, [.5, .75], [.5, .25]).scale).toEqual([1, .0001])
  })
})
