import { describe, expect, it } from 'vitest'
import { Matrix2D } from '../../geometry/Matrix2D'
import { emptyScene, newSplineLayerFromData } from '../../defaults'
import { splineTopologyCommand } from '../../editor/spline/topologyCommand'
import { createPolylineSpline, mergeSplineData } from '..'
import { assertSplineTopology } from '.'
import { splineWeldGroups, weldSplinePointGroups } from './weld'
import { connectSplineEdges } from './connectEdges'

/** Build open contours with predictable local-pixel positions and independent IDs. */
function line(points: number[][]) {
  return createPolylineSpline(points.map(([x, y]) => ({ x, y })), false)
}

describe('Weld, Fuse, Break and Edge Connect', () => {
  it('groups four selected points into two independent composition-radius pairs and merges both in one command', () => {
    const a = line([[0, 0], [20, 0], [20, 20], [0, 20]])
    const b = line([[.5, 0], [-20, 0], [-20, 20], [.5, 20]])
    const data = mergeSplineData(a, b)
    const [a1, a2] = [Object.keys(a.points)[0], Object.keys(a.points).at(-1)!]
    const [b1, b2] = [Object.keys(b.points)[0], Object.keys(b.points).at(-1)!]
    const ids = [a1, b1, a2, b2]
    const matrix = new Matrix2D(2, 0, 0, 1, 3, 0)
    expect(splineWeldGroups(data, ids, .9, matrix)).toEqual([])
    expect(splineWeldGroups(data, ids, 1, matrix)).toEqual([[a1, b1], [a2, b2]])
    const scene = emptyScene(), layer = newSplineLayerFromData(data); scene.layers = [layer]
    const { command, result } = splineTopologyCommand(scene, layer.id, 'point', ids, { kind: 'weldGroup', radiusPx: 1 })
    const next = command!.execute(scene), welded = next.layers[0].spline!
    expect(result.ids).toEqual([a1, a2])
    expect(welded.points[a1]).toMatchObject({ x: .25, y: 0 })
    expect(welded.points[a2]).toMatchObject({ x: .25, y: 20 })
    expect(welded.points[b1]).toBeUndefined()
    expect(welded.points[b2]).toBeUndefined()
    expect(Object.values(welded.contours)).toHaveLength(1)
    expect(Object.values(welded.contours)[0].closed).toBe(true)
    expect(Object.keys(welded.segments)).toHaveLength(6)
    assertSplineTopology(welded)
    expect(command!.undo(next)).toEqual(scene)
  })

  it('anchors Target Weld to the first ID, reverses the anchor when picks are swapped and leaves unrelated points untouched', () => {
    const a = line([[0, 0], [10, 0]]), b = line([[30, 5], [50, 5]])
    const data = mergeSplineData(a, b)
    const first = Object.keys(a.points)[1], second = Object.keys(b.points)[0], unrelated = Object.keys(a.points)[0]
    for (const pair of [[first, second], [second, first]]) {
      const result = weldSplinePointGroups(data, [pair], true)
      expect(result.data.points[pair[0]]).toMatchObject({ x: data.points[pair[0]].x, y: data.points[pair[0]].y })
      expect(result.data.points[pair[1]]).toBeUndefined()
      expect(result.data.points[unrelated]).toEqual(data.points[unrelated])
      assertSplineTopology(result.data)
    }
  })

  it('collapses adjacent points on the same contour across the closed seam without losing its remaining edges', () => {
    const path = createPolylineSpline([[0, 0], [20, 0], [20, 20], [0, 20], [0, 1]].map(([x, y]) => ({ x, y })), true)
    const contour = Object.values(path.contours)[0]
    const [first, last] = [contour.pointIds[0], contour.pointIds.at(-1)!]
    const result = weldSplinePointGroups(path, [[first, last]])
    assertSplineTopology(result.data)
    expect(result.data.contours[contour.id].segmentIds).toEqual(contour.segmentIds.slice(0, -1))
    expect(result.data.points[first]).toMatchObject({ x: 0, y: .5 })
  })

  it('breaks every eligible selected point alongside open endpoints and preserves Fuse as a centroid-only change', () => {
    const data = line([[0, 0], [10, 10], [20, 0], [30, 15]])
    const scene = emptyScene(), layer = newSplineLayerFromData(data); scene.layers = [layer]
    const ids = Object.keys(data.points)
    const cut = splineTopologyCommand(scene, layer.id, 'point', ids.slice(0, 3), { kind: 'break' })
    const next = cut.command!.execute(scene), cutData = next.layers[0].spline!
    expect(cut.result.reason).toContain('already separate')
    expect(cut.result.ids).toHaveLength(4)
    expect(Object.values(cutData.contours)).toHaveLength(3)
    expect(cutData.points[ids[0]]).toEqual(data.points[ids[0]])
    assertSplineTopology(cutData)
    expect(cut.command!.undo(next)).toEqual(scene)
    const fuse = splineTopologyCommand(scene, layer.id, 'point', [ids[0], ids[1]], { kind: 'fuse' })
    const result = fuse.command!.execute(scene).layers[0].spline!
    for (const id of [ids[0], ids[1]]) expect(result.points[id]).toMatchObject({ x: 5, y: 5 })
    expect(Object.keys(result.points)).toEqual(ids)
    expect(result.segments).toEqual(data.segments)
  })

  it('connects reversed parallel edges with evenly spaced links and preserves the original geometry exactly', () => {
    const a = line([[0, 0], [100, 0]]), b = line([[100, 20], [0, 20]]), data = mergeSplineData(a, b)
    const result = connectSplineEdges(data, Object.keys(data.segments), 3)
    expect(result.edgeIds).toHaveLength(3)
    result.edgeIds.forEach((id, index) => {
      const edge = result.data.segments[id], x = (index + 1) * 25
      expect(result.data.points[edge.fromPointId]).toMatchObject({ x, y: 0 })
      expect(result.data.points[edge.toPointId]).toMatchObject({ x, y: 20 })
    })
    for (const id of Object.keys(data.segments)) expect(result.data.segments[id]).toBe(data.segments[id])
    assertSplineTopology(result.data)
  })
})
