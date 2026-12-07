import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newSplineLayerFromData } from '../../defaults'
import { prepareAddModifier, makeSetModifierSettingsCmd } from '../../editor/modifiers/commands'
import { prepareGeometryConversion } from '../../editor/commands-geometry-conversion'
import { splineEditCommand } from '../../editor/spline/editCommand'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { createPolylineSpline, createRectangleSpline, moveSplinePoint, setSegmentType } from '../../spline'
import { editableSplineLayer } from '../../spline/edit/authoringGuard'
import { divideSplineEdges } from '../../spline/topology'
import { geometryModifierRegistry, modifierSupportsSplineMode, normalizeSceneSplineModifierSources, projectModifierLayer } from '..'

/** Construct a real editor source with no animation or rendering extras. */
function fixture(data = createRectangleSpline({ width: 140, height: 100 })) {
  const layer = newSplineLayerFromData(data), scene = emptyScene()
  scene.layers = [layer]
  return { scene, layer, data }
}

describe('editable spline modifier recipes', () => {
  it('reopens legacy output snapshots as source and recomputes point edits with exact Undo', () => {
    const { scene, layer, data } = fixture()
    const active = prepareAddModifier(scene, layer.id, 'zigZag').command.execute(scene)
    const layerResult = projectModifierLayer(active.layers[0], true)
    const saved = { ...active, layers: [{ ...active.layers[0], spline: layerResult.spline }] }
    const reloaded = normalizeSceneSplineModifierSources(parseSceneJson(JSON.stringify(saved), true))
    expect(normalizeSceneSplineModifierSources(reloaded)).toBe(reloaded)
    const source = editableSplineLayer(reloaded, layer.id).spline
    expect(source).toEqual(data)
    expect(projectModifierLayer(reloaded.layers[0], true).spline).toEqual(layerResult.spline)
    const point = Object.values(source.points)[0]
    const edit = splineEditCommand(reloaded, layer.id, { kind: 'point', ids: [point.id] },
      spline => moveSplinePoint(spline, point.id, point.x - 15, point.y))!
    const updated = edit.execute(reloaded)
    expect(editableSplineLayer(updated, layer.id).spline.points[point.id].x).toBe(point.x - 15)
    expect(projectModifierLayer(updated.layers[0], true).spline).not.toEqual(layerResult.spline)
    expect(edit.undo(updated)).toEqual(reloaded)
  })

  it('edits the Convert Spline row in front of enabled modifiers without replacing Basic Shape source', () => {
    const scene = emptyScene(), layer = newRectLayer()
    scene.layers = [{ ...layer, style: { ...layer.style, cornerRadius: 0 } }]
    const converted = prepareGeometryConversion(scene, [layer.id], 'spline').command.execute(scene)
    const active = prepareAddModifier(converted, layer.id, 'zigZag').command.execute(converted)
    const source = editableSplineLayer(active, layer.id).spline, point = Object.values(source.points)[0]
    const edit = splineEditCommand(active, layer.id, { kind: 'point', ids: [point.id] },
      data => moveSplinePoint(data, point.id, point.x - 10, point.y))!
    const changed = edit.execute(active), current = changed.layers[0], stack = current.modifierStack!
    expect(stack.source).toEqual(active.layers[0].modifierStack!.source)
    expect(stack.modifiers.map(record => record.type)).toEqual(['convertSpline', 'zigZag'])
    expect(stack.modifiers[0].settings.edited).toEqual(current.spline)
    expect(current.spline!.points[point.id].x).toBe(point.x - 10)
    expect(projectModifierLayer(current, true).spline).not.toEqual(projectModifierLayer(active.layers[0], true).spline)
    expect(edit.undo(changed)).toEqual(active)
  })

  it('maintains old Zig Zag recipes and uses deterministic seeded peak randomness when requested', () => {
    const { scene, layer } = fixture(createPolylineSpline([{ x: 0, y: 0 }, { x: 180, y: 0 }], false))
    const added = prepareAddModifier(scene, layer.id, 'zigZag'), active = added.command.execute(scene)
    const expected = projectModifierLayer(active.layers[0], true).spline!
    const old = structuredClone(active.layers[0])
    const stack = old.modifierStack!
    const { randomness: _randomness, seed: _seed, segmentIds: _segmentIds, ...settings } = stack.modifiers[0].settings
    old.modifierStack = { ...stack, modifiers: [{ ...stack.modifiers[0], settings }] }
    expect(projectModifierLayer(old, true).spline).toEqual(expected)
    const sample = (randomness: number, seed: number) => {
      const changed = makeSetModifierSettingsCmd(active, layer.id, added.modifierId, { randomness, seed }).execute(active)
      return projectModifierLayer(changed.layers[0], true, false).spline!
    }
    expect(sample(0, 42)).toEqual(expected)
    expect(sample(80, 42)).toEqual(sample(80, 42))
    expect(sample(80, 43)).not.toEqual(sample(80, 42))
    expect(sample(80, 42)).not.toEqual(expected)
  })

  it('applies Noise with a stable seed and independently preserves or moves open endpoints', () => {
    const { scene, layer, data } = fixture(createPolylineSpline([{ x: 0, y: 0 }, { x: 180, y: 0 }], false))
    const id = Object.keys(data.subShapes)[0], contour = Object.values(data.contours)[0]
    const added = prepareAddModifier(scene, layer.id, 'splineNoise', { mode: 'object', objectIds: [id] })
    const active = added.command.execute(scene)
    expect(added.warning).toBeUndefined()
    const a = projectModifierLayer(active.layers[0], true, false).spline!
    expect(a).toEqual(projectModifierLayer(active.layers[0], true, false).spline)
    expect(Object.keys(a.points)).toHaveLength(16) // 180 local px / (48 / 4) + both endpoints.
    expect(Object.values(a.points).every(point => Math.abs(point.y) <= 5)).toBe(true)
    expect(Object.values(a.points).some(point => Math.abs(point.y) > .01)).toBe(true)
    for (const pointId of contour.pointIds) expect(a.points[pointId]).toEqual(data.points[pointId])
    const changed = makeSetModifierSettingsCmd(active, layer.id, added.modifierId, { seed: 42, preserveEndpoints: false }).execute(active)
    const b = projectModifierLayer(changed.layers[0], true).spline!
    expect(b).not.toEqual(a)
    expect(contour.pointIds.some(pointId => b.points[pointId].y !== 0)).toBe(true)
  })

  it.each(['zigZag', 'splineNoise'])('%s captures exact edges and leaves unselected cubic edges and controls unchanged', type => {
    const base = createRectangleSpline({ width: 160, height: 100 })
    const [top, right, bottom, left] = Object.values(base.contours)[0].segmentIds
    const curved = setSegmentType(base, right, 'cubic')
    const { scene, layer, data } = fixture(curved)
    const args = { mode: 'edge' as const, segmentIds: [top, bottom] }
    expect(modifierSupportsSplineMode(geometryModifierRegistry.get(type).descriptor, 'edge')).toBe(true)
    expect(modifierSupportsSplineMode(geometryModifierRegistry.get('roundCorners').descriptor, 'edge')).toBe(false)
    expect(() => prepareAddModifier(scene, layer.id, 'roundCorners', args)).toThrow(/unavailable/)
    expect(() => prepareAddModifier(scene, layer.id, type, { mode: 'edge', segmentIds: [top, 'missing'] })).toThrow(/existing/)
    const added = prepareAddModifier(scene, layer.id, type, args), active = added.command.execute(scene)
    expect(added.warning).toBeUndefined()
    expect(active.layers[0].modifierStack!.modifiers[0].settings.segmentIds).toEqual([top, bottom])
    const visual = projectModifierLayer(active.layers[0], true, false).spline!
    expect(visual).toEqual(projectModifierLayer(active.layers[0], true, false).spline)
    expect(visual.segments[top]).toBeUndefined()
    expect(visual.segments[bottom]).toBeUndefined()
    expect(visual.segments[right]).toEqual(data.segments[right])
    expect(visual.segments[left]).toEqual(data.segments[left])
    expect(visual.handles).toEqual(data.handles)
    for (const id of Object.keys(data.points)) expect(visual.points[id]).toEqual(data.points[id])
    const topology = splineEditCommand(active, layer.id, { kind: 'topology' },
      spline => divideSplineEdges(spline, [left], 2))!
    const updated = topology.execute(active)
    expect(projectModifierLayer(updated.layers[0], true).spline!.segments[right]).toEqual(data.segments[right])
    const conflict = splineEditCommand(active, layer.id, { kind: 'topology' },
      spline => divideSplineEdges(spline, [top], 2))!
    expect(() => conflict.execute(active)).toThrow(/Reselect this modifier’s edges/)
  })
})
