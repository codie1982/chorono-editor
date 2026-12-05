import { expect, it } from 'vitest'
import { emptyScene, newRectLayer, newSplineLayerFromData } from '../../defaults'
import { createRectangleSpline, moveSplinePoint, setSegmentType } from '../../spline'
import { projectModifierLayer, sampleModifierStackForFrame } from '../../modifiers/scene'
import { modifierParameterChannels } from '../../modifiers/parameterAnimation'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { prepareGeometryConversion } from '../../editor/commands-geometry-conversion'
import { splineEditCommand } from '../../editor/spline/editCommand'
import type { ChronoScene } from '../../types'
import { fakeEditor } from './support/fakeEditor'

/** Run the same registered stack command directly or inside an isolated
 * QuickJS draft via the normal MCP plan/apply lifecycle. */
async function editStack(editor: ReturnType<typeof fakeEditor>, operation: Record<string, unknown>, script = false) {
  if (!script) return editor.call('edit_2d_modifier_stack', { layerId: 'art', operation })
  const before = editor.host.editor.getScene()
  const plan = await editor.call('run_script', { dryRun: true,
    code: `scene.get('art').geometry2d('edit_2d_modifier_stack', {operation:${JSON.stringify(operation)}})` })
  expect(editor.host.editor.getScene()).toBe(before)
  return editor.rawCall('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
}

function fixture(): ChronoScene {
  return { ...emptyScene(), layers: [{ ...newRectLayer(), id: 'art' }],
    timelines: [{ id: 'main', durationMs: 1000, loop: false, autoplay: false, tracks: [] }] }
}

it.each([false, true])('scopes geometry, renames slots and collapses a sampled frame through QuickJS=%s', async script => {
  const editor = fakeEditor()
  try {
    const source = fixture(), rectangle = createRectangleSpline({ width: 160, height: 120 })
    const [target, right, opposite] = Object.values(rectangle.contours)[0].segmentIds
    const data = setSegmentType(rectangle, right, 'cubic')
    source.layers = [{ ...newSplineLayerFromData(data), id: 'art' }]
    editor.replaceDocument(source)
    await editStack(editor, { kind: 'add', type: 'zigZag', selection: { kind: 'spline', mode: 'edge', ids: [target] } }, script)
    const active = editor.host.editor.getScene()
    const slot = active.layers[0].modifierStack!.modifiers[0]
    expect(slot.settings.segmentIds).toEqual([target])
    expect(slot.enabled).toBe(true)
    const visual = projectModifierLayer(active.layers[0], true, false).spline!
    expect(visual.segments[target]).toBeUndefined()
    expect(visual.segments[right]).toEqual(data.segments[right])
    expect(visual.segments[opposite]).toEqual(data.segments[opposite])
    expect(visual.handles).toEqual(data.handles)
    await expect(editStack(editor, { kind: 'add', type: 'splineNoise', selection: { kind: 'spline', mode: 'edge', ids: ['stale'] } }, script)).rejects.toThrow(/existing/i)
    expect(editor.host.editor.getScene()).toBe(active)
    await editStack(editor, { kind: 'rename', modifierId: slot.id, name: 'Wave edge' }, script)
    const renamed = editor.host.editor.getScene()
    expect(renamed.layers[0].modifierStack!.modifiers[0]).toEqual({ ...slot, name: 'Wave edge' })
    expect(projectModifierLayer(renamed.layers[0], true, false).spline).toEqual(visual)
    await editStack(editor, { kind: 'add', type: 'splineNoise', selection: { kind: 'spline', mode: 'edge', ids: [opposite] } }, script)
    const beforeKey = editor.host.editor.getScene()
    expect(beforeKey.layers[0].modifierStack!.modifiers[1].settings.segmentIds).toEqual([opposite])
    const property = modifierParameterChannels(beforeKey.layers[0]).find(channel =>
      channel.record.id === slot.id && channel.field.key === 'amplitudePx')!.path
    for (const [field, keyframes] of [['opacity', [{ timeMs: 0, value: .4 }]], [property, [{ timeMs: 0, value: 4 }, { timeMs: 800, value: 20 }]]] as const)
      await editor.call('upsert_keyframes', { layerId: 'art', timelineId: 'main', property: field, keyframes })
    const keyed = editor.host.editor.getScene(), layer = keyed.layers[0], frame = evaluateSceneFrame(keyed, 400)
    expect(frame.overrides.get('layers.art.' + property)).toBe(12)
    const expected = projectModifierLayer({ ...layer, modifierStack: sampleModifierStackForFrame(layer, layer.modifierStack!, frame.overrides) }, true, false).spline
    await expect(editStack(editor, { kind: 'collapse' }, script)).rejects.toThrow(/playhead/i)
    await editStack(editor, { kind: 'collapse', timeMs: 400 }, script)
    const collapsed = editor.host.editor.getScene()
    expect(collapsed.layers[0].modifierStack).toBeUndefined()
    expect(collapsed.layers[0].spline).toEqual(expected)
    expect(collapsed.timelines[0].tracks).toEqual(keyed.timelines[0].tracks.filter(track => track.target.endsWith('opacity')))
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(keyed)
  } finally { await editor.close() }
}, 15000)

it.each([false, true])('restores a converted source and retains modifiers/effects through QuickJS=%s', async script => {
  const editor = fakeEditor()
  try {
    const source = fixture(), converted = prepareGeometryConversion(source, ['art'], 'spline').command.execute(source)
    const layer = converted.layers[0], point = Object.values(layer.spline!.points)[0]
    const command = splineEditCommand(converted, 'art', { kind: 'point', ids: [point.id] },
      data => moveSplinePoint(data, point.id, point.x - 15, point.y))!
    editor.replaceDocument(command.execute(converted))
    await editStack(editor, { kind: 'add', type: 'zigZag' }, script)
    const operation = { kind: 'add', id: 'blur', type: 'blur', params: { radius: 12 } }
    if (script) {
      const plan = await editor.call('run_script', { dryRun: true,
        code: `scene.get('art').editEffect(${JSON.stringify(operation)})` })
      await editor.rawCall('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
    } else await editor.call('edit_2d_effect_stack', { layerId: 'art', operation })
    const changed = editor.host.editor.getScene()
    const [, added] = changed.layers[0].modifierStack!.modifiers
    await editStack(editor, { kind: 'rebuild' }, script)
    const rebuilt = editor.host.editor.getScene().layers[0]
    const [sourceSlot, rebuiltZigZag] = rebuilt.modifierStack!.modifiers
    expect(rebuilt.spline!.points[point.id]).toEqual(point)
    expect(sourceSlot.settings.edited).toBeUndefined()
    expect(rebuiltZigZag).toEqual(added)
    expect(rebuilt.effectsChain).toEqual(changed.layers[0].effectsChain)
    expect(rebuilt.effectsChain).toMatchObject([{ id: 'blur', params: { radius: 12 } }])
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(changed)
  } finally { await editor.close() }
}, 15000)
