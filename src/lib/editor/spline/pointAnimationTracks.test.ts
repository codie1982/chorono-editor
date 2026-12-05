import { describe, expect, it } from 'vitest'
import { emptyScene, newSplineLayerFromData, newTimeline } from '@/lib/defaults'
import { createPolylineSpline, setSplinePointType } from '@/lib/spline'
import { splinePointPoseValues, splinePointPositionPaths } from '@/lib/spline/animation/pointPosition'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { materializeLayerOverrides } from '@/lib/render/materializeOverrides'
import { splineTopologyCommand } from './topologyCommand'
import { splineEditCommand } from './editCommand'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import type { ChronoScene } from '@/lib/types'

/** Test a travelling signal over explicit stable IDs in one native timeline. */
function waveform() {
  const scene = emptyScene()
  const layer = newSplineLayerFromData(createPolylineSpline(Array.from({ length: 24 }, (_, index) => ({ x: index * 20, y: 0 })), false))
  const timeline = { ...newTimeline(), durationMs: 1000, loop: false }
  const spline = layer.spline!, points = Object.values(spline.points)
  const paths = splinePointPositionPaths(layer, points.map(point => point.id), timeline)
  const selectedTargets = new Set(paths.map(path => `layers.${layer.id}.${path}`))
  let edited: ChronoScene = { ...scene, layers: [layer], timelines: [timeline] }
  for (const timeMs of [0, 500, 1000]) {
    const positions = new Map(points.map((point, index) => [point.id, { x: point.x, y: Math.sin((index * .45) - (timeMs / 1000) * Math.PI) * 30 }]))
    const plan = prepareSetKey(edited, { keyset: 'selected', timelineId: timeline.id, layerIds: [layer.id], timeMs,
      selectedTargets, authoredValues: splinePointPoseValues(layer.id, paths, positions) })
    expect(plan.diagnostics).toEqual([])
    edited = plan.command!.execute(edited)
  }
  return { layer, points, edited }
}

describe('native spline point position tracks', () => {
  it('interpolates a wave on 24 independent anchors; removal keeps every other record and Undo restores all', () => {
    const { layer, points, edited } = waveform()
    const at250 = materializeLayerOverrides(layer, evaluateSceneFrame(edited, 250).overrides).spline!
    expect(edited.timelines[0].tracks).toHaveLength(48)
    points.forEach((point, index) => {
      const phase = index * .45
      expect(at250.points[point.id].x).toBe(point.x)
      expect(at250.points[point.id].y).toBeCloseTo(15 * (Math.sin(phase) + Math.sin(phase - Math.PI / 2)), 8)
    })
    const deletedId = points[10].id
    const command = splineTopologyCommand(edited, layer.id, 'point', [deletedId], { kind: 'delete' }).command!
    const next = command.execute(edited)
    expect(next.layers[0].spline?.points[deletedId]).toBeUndefined()
    expect(next.timelines[0].tracks).toEqual(edited.timelines[0].tracks.filter(track => !track.target.includes('.' + deletedId + '.')))
    expect(next.timelines[0].tracks.every(track => edited.timelines[0].tracks.includes(track))).toBe(true)
    expect(command.undo(next)).toEqual(edited)
  })

  it('translates Bézier handles with point animation while retaining an explicit absolute handle axis and rejecting orphan coordinates', () => {
    const { layer, points } = waveform(), point = points[8]
    const spline = setSplinePointType(layer.spline!, point.id, 'bezier')
    const handle = Object.values(spline.handles).find(handle => handle.pointId === point.id)!
    const prefix = `layers.${layer.id}.spline.`
    const frame = materializeLayerOverrides({ ...layer, spline }, new Map([
      [prefix + `points.${point.id}.x`, point.x + 20], [prefix + `points.${point.id}.y`, point.y - 15],
      [prefix + `handles.${handle.id}.x`, 7], [prefix + 'points.missing.x', 44],
    ])).spline!
    expect(frame.points[point.id].type).toBe('bezier')
    expect(frame.handles[handle.id]).toMatchObject({ x: 7, y: handle.y - 15 })
    expect(frame.points.missing).toBeUndefined()
    expect(spline.handles[handle.id]).toBe(handle)
    expect(frame.segments).toBe(spline.segments)
  })

  it('prunes removed handle owners on both timelines and restores every key on Undo', () => {
    const { layer, points, edited } = waveform()
    const [point, sibling] = points.slice(9, 11)
    const spline = setSplinePointType(setSplinePointType(layer.spline!, point.id, 'bezier'), sibling.id, 'smooth')
    const current = { ...layer, spline }
    const rooted = { ...edited, layers: [current], timelines: [...edited.timelines, newTimeline()] }
    const handles = Object.values(spline.handles)
    const target = (id: string) => `layers.${layer.id}.spline.handles.${id}.x`
    const selectedTargets = new Set(handles.map(handle => target(handle.id)))
    let scene: ChronoScene = rooted
    for (const timeline of scene.timelines) {
      const plan = prepareSetKey(scene, { timelineId: timeline.id, layerIds: [layer.id], timeMs: 0,
        keyset: 'selected', selectedTargets, authoredValues: new Map(handles.map(handle => [target(handle.id), handle.x + 18])) })
      expect(plan.diagnostics).toEqual([])
      scene = plan.command!.execute(scene)
    }
    const removed = new Set(handles.filter(handle => handle.pointId === point.id).map(handle => target(handle.id)))
    const corner = splineEditCommand(scene, layer.id, { kind: 'pointType' }, data => setSplinePointType(data, point.id, 'corner'))!
    const converted = corner.execute(scene)
    converted.timelines.forEach((timeline, index) => {
      expect(timeline.tracks).toEqual(scene.timelines[index].tracks.filter(track => !removed.has(track.target)))
      expect(timeline.tracks.every(track => scene.timelines[index].tracks.includes(track))).toBe(true)
    })
    expect(converted.layers[0].spline!.points[point.id].type).toBe('corner')
    expect(parseSceneJson(JSON.stringify(converted), true)).toEqual(converted)
    expect(corner.undo(converted)).toEqual(scene)

    const erase = splineTopologyCommand(scene, layer.id, 'point', [point.id], { kind: 'delete' }).command!
    const deleted = erase.execute(scene)
    expect(deleted.layers[0].spline!.points[point.id]).toBeUndefined()
    expect(deleted.timelines[1].tracks).toEqual(scene.timelines[1].tracks.filter(track => !removed.has(track.target)))
    expect(erase.undo(deleted)).toEqual(scene)
  })
})
