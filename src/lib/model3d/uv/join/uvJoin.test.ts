import { describe, expect, it } from 'vitest'
import type { UvPoint } from '../modelUvChannels'
import { buildUvTopology, type UvMeshFace } from '../uvTopology'
import { planUvStitch, type UvStitchOptions } from './uvStitch'
import { planUvWeld } from './uvWeld'

const rest = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, -1, 0], [0, 1, 1], [-1, 0, 1]] as const
const separated: readonly UvPoint[] = [[.1, .45], [.5, .45], [.1, .85], [.7, .4], [.7, .2], [.9, .4]]
const stitch: UvStitchOptions = { anchor: 'first', align: true, scale: true, bias: 0, weld: true }

/** Corner-owned UV fixture with exactly one shared geometric seam. */
function pair(points = separated, second = [1, 0, 3]) {
  const faces: UvMeshFace[] = [[0, 1, 2], second].map((vertices, f) => ({
    id: `f${f}`, corners: vertices.map((vertex, c) => ({ id: `c${f * 3 + c}`, vertexId: `v${vertex}`, position: rest[vertex] })),
  }))
  return buildUvTopology(faces, { id: 'uv_test', name: 'UV0', set: 0, points: Object.fromEntries(points.map((uv, i) => [`c${i}`, uv])),
    cuts: ['v0_v1'], seams: ['v0_v1'] }, corner => corner.id)
}
describe('UV joining', () => {
  it('aligns rotated unequal-size islands and closes only the corresponding edge', () => {
    const source = pair()
    const result = planUvStitch(source, ['v0_v1'], stitch, {})
    expect(result.corners.c0).toEqual(separated[0])
    expect(result.corners.c1).toEqual(separated[1])
    expect(result.corners.c4).toEqual(result.corners.c0)
    expect(result.corners.c3).toEqual(result.corners.c1)
    expect(result.corners.c5[0]).toBeCloseTo(.5, 10)
    expect(result.corners.c5[1]).toBeCloseTo(.05, 10)
    expect(result.join).toEqual({ groups: [['c0', 'c4'], ['c1', 'c3']], closeEdges: ['v0_v1'] })
    expect(source.faces.get('f1')?.corners[1].uv).toEqual(separated[4])
  })

  it('joins all the shared copies of a vertex along multiple corresponding edges', () => {
    const patches = [[0, 1, 2], [0, 2, 3], [0, 4, 1], [0, 3, 4]]
    const planar = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]] as const
    const faces: UvMeshFace[] = patches.map((vertices, f) => ({
      id: `f${f}`, corners: vertices.map((vertex, i) => ({ id: `c${f * 3 + i}`, vertexId: `v${vertex}`, position: planar[vertex] })),
    }))
    const points = Object.fromEntries(faces.flatMap((face, f) => face.corners.map(corner => [
      corner.id, [corner.position[0] * .2 + (f < 2 ? .25 : .75), corner.position[1] * .2 + .5],
    ]))) as Record<string, UvPoint>
    const topology = buildUvTopology(faces, { id: 'uv_test', name: 'UV0', set: 0, points, cuts: ['v0_v1', 'v0_v3'] }, corner => corner.id)
    const result = planUvStitch(topology, ['v0_v1', 'v0_v3'], stitch, {})
    expect(result.join?.groups.some(group => [...group].sort().join() === ['c0', 'c3', 'c6', 'c9'].join())).toBe(true)
    expect(result.join?.closeEdges).toEqual(['v0_v1', 'v0_v3'])
    expect(result.corners.c9).toEqual([.25, .5])
    expect(result.corners.c7[0]).toBeCloseTo(.25, 10)
    expect(result.corners.c7[1]).toBeCloseTo(.3, 10)
  })

  it('fits in square texels when scaling is disabled and keeps independent alignment', () => {
    const result = planUvStitch(pair(), ['v0_v1'], { ...stitch, scale: false, weld: false }, {}, [2048, 1024])
    expect(result.join).toBeUndefined()
    expect(result.cuts).toEqual(['v0_v1'])
    expect(result.corners.c0).toBeUndefined()
    expect(result.corners.c1).toBeUndefined()
    expect(result.corners.c4).toEqual(separated[0])
    expect(result.corners.c5[0]).toBeCloseTo(.35, 10)
    expect(result.corners.c5[1]).toBeCloseTo(.05, 10)
  })

  it('supports either anchor, weighted placement and conflicts with exact pins', () => {
    const source = pair()
    const reversed = planUvStitch(source, ['v0_v1'], { ...stitch, anchor: 'second' }, {})
    expect(reversed.join?.groups[0][0]).toBe('c3')
    expect(reversed.corners.c3).toEqual(separated[3])
    const weighted = planUvWeld(source, { mode: 'edge', ids: ['v0_v1'] }, 'weighted', .1, {})
    expect(weighted.corners.c0[0]).toBeCloseTo(.16)
    expect(weighted.corners.c0[1]).toBeCloseTo(.425)
    expect(() => planUvStitch(source, ['v0_v1'], stitch, { c0: { uv: separated[0] }, c4: { uv: separated[4] } }))
      .toThrow('conflicting hard pin')
    expect(() => planUvStitch(source, ['v0_v1'], stitch, { c4: { uv: separated[4] } }))
      .toThrow('hard pin')
  })

  it('welds only selected geometric point counterparts and refuses fragmented UV fans', () => {
    const coincident: readonly UvPoint[] = [...separated.slice(0, 3), separated[1], separated[0], [.5, .05]]
    const source = pair(coincident)
    expect(() => planUvWeld(pair(), { mode: 'edge', ids: ['v0_v1'] }, 'coincident', 0, {})).toThrow('matching UV coordinates')
    expect(() => planUvWeld(source, { mode: 'point', ids: ['c0', 'c3'] }, 'coincident', 0, {})).toThrow('source vertex')
    expect(() => planUvWeld(source, { mode: 'point', ids: ['c0', 'c4'] }, 'coincident', 0, {})).toThrow('disconnect')
    const welded = planUvWeld(source, { mode: 'point', ids: ['c4', 'c0', 'c1', 'c3'] }, 'coincident', 0, {})
    expect(welded.join).toEqual({ groups: [['c4', 'c0'], ['c1', 'c3']], closeEdges: ['v0_v1'] })
    expect(() => planUvWeld(pair(coincident, [0, 4, 5]), { mode: 'point', ids: ['c0', 'c3'] }, 'first', 0, {})).toThrow('disconnect')
  })

  it('rejects a local fold and an overlap from joining opposing chart orientations', () => {
    const overlapping = pair([...separated.slice(0, 3), separated[1], separated[0], [.5, .8]])
    expect(() => planUvWeld(overlapping, { mode: 'edge', ids: ['v0_v1'] }, 'coincident', 0, {})).toThrow('overlap')
    const source = pair([...separated.slice(0, 3), [.6, .95], [.2, .95], [.4, .7]])
    expect(() => planUvWeld(source, { mode: 'edge', ids: ['v0_v1'] }, 'first', 0, {})).toThrow(/flip or collapse/)
  })
})
