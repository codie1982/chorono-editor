import { describe, expect, it } from 'vitest'
import { emptyScene, newSplineLayerFromData, newTimeline } from '../../defaults'
import { makeBakeModifierStackCmd, makeMoveModifierCmd, makeRemoveModifierCmd, makeRenameModifierCmd,
  makeToggleModifierCmd, prepareAddModifier } from '../../editor/modifiers/commands'
import { defaultRuntimeSceneCompiler } from '../../export/runtime/RuntimeSceneCompiler'
import { assertRasterLayerSupport } from '../../export/raster/assertRasterLayerSupport'
import { exportSVG } from '../../export/vector/SVGExporter'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { createPolylineSpline } from '../../spline'
import { prepareSetKey } from '../../timeline/authoring/setKey'
import { isLayerTimelineProperty } from '../../timeline/authoring/timelinePropertyScope'
import { upsertKeyframe } from '../../timeline/keyframeOps'
import type { AnimatableValue, ChronoScene, Track } from '../../types'
import { modifierParameterChannel, modifierParameterPath, sampleModifierParameter } from '../parameterAnimation'

function fixture() {
  const layer = newSplineLayerFromData(createPolylineSpline([{ x: 0, y: 0 }, { x: 100, y: 0 }], false))
  const base: ChronoScene = { ...emptyScene(), layers: [layer], timelines: [newTimeline()] }
  const { command, modifierId } = prepareAddModifier(base, layer.id, 'zigZag')
  return { scene: command.execute(base), layerId: layer.id, modifierId }
}

function setKey(scene: ChronoScene, target: string, timeMs: number, value: AnimatableValue) {
  const plan = prepareSetKey(scene, { timelineId: scene.timelines[0].id, timeMs, layerIds: [scene.layers[0].id],
    keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, value]]) })
  expect(plan.diagnostics).toEqual([])
  return plan.command!.execute(scene)
}

function amplitude(scene: ChronoScene, timeMs: number) {
  const spline = prepareRenderFrame(scene, timeMs).scene.layers[0].spline!
  return Math.max(...Object.values(spline.points).map(point => Math.abs(point.y)))
}

describe('modifier parameter Timeline channels', () => {
  it('evaluates native keys through spline rendering and the portable/static output paths', () => {
    const { scene, layerId, modifierId } = fixture(), path = modifierParameterPath(modifierId, 'amplitudePx')
    const target = `layers.${layerId}.${path}`
    const keyed = setKey(setKey(scene, target, 0, 2), target, 800, 10)
    expect(keyed.timelines[0].layerIds).toContain(layerId)
    const loaded = parseSceneJson(JSON.stringify(keyed), true)
    expect(loaded.timelines[0].tracks).toEqual(keyed.timelines[0].tracks)
    expect([0, 400, 800].map(ms => amplitude(loaded, ms))).toEqual([2, 6, 10])
    expect(loaded.layers[0].modifierStack?.modifiers[0].settings.amplitudePx).toBe(5)
    expect(prepareRenderFrame(loaded, 400).scene.layers[0].modifierStack).toBeUndefined()
    const at400 = prepareRenderFrame(loaded, 400)
    expect(() => assertRasterLayerSupport(loaded, undefined, at400.overrides, 400)).not.toThrow()
    expect(() => assertRasterLayerSupport(loaded, undefined, new Map([[target, 'invalid']]), 400)).toThrow(/Invalid evaluated value.*Amplitude/)
    expect(exportSVG(loaded, { timeMs: 200 }).svg).not.toEqual(exportSVG(loaded, { timeMs: 600 }).svg)
    expect(() => exportSVG(loaded, { animated: true })).toThrow(/Animated SVG cannot evaluate modifier geometry/)
    expect(() => defaultRuntimeSceneCompiler.compile(loaded)).toThrow(/Runtime JSON cannot evaluate animated modifier geometry/)
    expect(() => makeBakeModifierStackCmd(loaded, layerId)).toThrow(/Remove modifier parameter keys/)
  })

  it('keeps ID-based tracks through rename, reorder and disable, and restores exact tracks after remove/undo', () => {
    const { scene, layerId, modifierId } = fixture(), path = modifierParameterPath(modifierId, 'amplitudePx')
    const target = `layers.${layerId}.${path}`
    const keyed = setKey(setKey(scene, target, 0, 8), `layers.${layerId}.opacity`, 0, .7)
    const renamed = makeRenameModifierCmd(keyed, layerId, modifierId, 'Fine waves').execute(keyed)
    const second = prepareAddModifier(renamed, layerId, 'puckerBloat')
    const added = second.command.execute(renamed)
    const reordered = makeMoveModifierCmd(added, layerId, modifierId, 1).execute(added)
    expect(modifierParameterChannel(reordered.layers[0], path)?.label).toBe('Fine waves · Amplitude')
    expect(reordered.timelines[0].tracks).toEqual(keyed.timelines[0].tracks)
    const off = makeToggleModifierCmd(reordered, layerId, modifierId, false).execute(reordered)
    expect(amplitude(off, 0)).toBe(0)
    expect(amplitude(makeToggleModifierCmd(off, layerId, modifierId, true).execute(off), 0)).toBeCloseTo(8)
    const remove = makeRemoveModifierCmd(reordered, layerId, modifierId)
    const removed = remove.execute(reordered)
    expect(removed.timelines[0].tracks.map(track => track.target)).toEqual([`layers.${layerId}.opacity`])
    expect(remove.undo(removed)).toBe(reordered)
    expect(remove.execute(remove.undo(removed))).toEqual(removed)
  })

  it('collapses an explicit playhead sample and restores the keyed selection and stack on Undo', () => {
    const layer = newSplineLayerFromData(createPolylineSpline([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }], false))
    const scene = { ...emptyScene(), layers: [layer], timelines: [newTimeline()] }
    const edgeId = Object.keys(layer.spline!.segments)[0]
    const added = prepareAddModifier(scene, layer.id, 'zigZag', { mode: 'edge', segmentIds: [edgeId] })
    const scoped = added.command.execute(scene)
    const target = `layers.${layer.id}.${modifierParameterPath(added.modifierId, 'amplitudePx')}`
    const opacity = `layers.${layer.id}.opacity`
    const keyed = setKey(setKey(setKey(scoped, target, 0, 2), target, 800, 10), opacity, 400, .7)
    const frame = prepareRenderFrame(keyed, 400), expected = frame.scene.layers[0].spline
    const peakHeight = (spline: typeof expected) => Math.max(...Object.values(spline!.points)
      .filter(point => !layer.spline!.points[point.id]).map(point => Math.abs(point.y)))
    expect(peakHeight(expected)).toBe(6)
    const collapse = makeBakeModifierStackCmd(keyed, layer.id, frame)
    const baked = collapse.execute(keyed)
    expect(baked.layers[0].spline).toEqual(expected)
    expect(baked.layers[0].modifierStack).toBeUndefined()
    expect(baked.timelines[0].tracks.map(track => track.target)).toEqual([opacity])
    expect(peakHeight(prepareRenderFrame(baked, 0).scene.layers[0].spline)).toBe(6)
    const undone = collapse.undo(baked)
    expect(undone).toBe(keyed)
    expect(undone.layers[0].modifierStack!.modifiers[0].settings.segmentIds).toEqual([edgeId])
    expect(collapse.execute(undone)).toEqual(baked)
    expect(() => makeBakeModifierStackCmd(keyed, layer.id, { overrides: new Map([[target, 'invalid']]) })).toThrow(/Invalid evaluated value/)
  })

  it('retains the held enum and boolean contracts and gives live instances the authored path', () => {
    const { scene, layerId, modifierId } = fixture()
    const amplitudeTarget = `layers.${layerId}.${modifierParameterPath(modifierId, 'amplitudePx')}`
    const repeater = prepareAddModifier(scene, layerId, 'splineRepeater')
    const added = repeater.command.execute(scene)
    const modeTarget = `layers.${layerId}.${modifierParameterPath(repeater.modifierId, 'mode')}`
    const orientTarget = `layers.${layerId}.${modifierParameterPath(repeater.modifierId, 'orientToAngle')}`
    let keyed = setKey(setKey(added, modeTarget, 0, 'linear'), modeTarget, 800, 'polar')
    keyed = setKey(setKey(keyed, orientTarget, 0, false), orientTarget, 800, true)
    expect(prepareRenderFrame(keyed, 400).overrides.get(modeTarget)).toBe('linear')
    expect(prepareRenderFrame(keyed, 400).overrides.get(orientTarget)).toBe(false)
    expect(prepareRenderFrame(keyed, 800).overrides.get(modeTarget)).toBe('polar')
    expect(prepareRenderFrame(keyed, 800).overrides.get(orientTarget)).toBe(true)
    const animated = setKey(scene, amplitudeTarget, 0, 20)
    const instance = { ...animated.layers[0], id: 'other-spline', instanceOf: layerId, modifierStack: undefined }
    const frame = prepareRenderFrame({ ...animated, layers: [...animated.layers, instance] }, 0)
    expect(frame.scene.layers[0].spline).not.toEqual(frame.scene.layers[1].spline)
    expect(Math.max(...Object.values(frame.scene.layers[1].spline!.points).map(point => Math.abs(point.y)))).toBe(5)
    expect(isLayerTimelineProperty(instance, modifierParameterPath(modifierId, 'amplitudePx'))).toBe(false)
  })

  it('rejects structural or out-of-domain writes and rounds sampled integers', () => {
    const { scene, layerId, modifierId } = fixture()
    const path = modifierParameterPath(modifierId, 'seed'), target = `layers.${layerId}.${path}`
    const layer = scene.layers[0]
    expect(isLayerTimelineProperty(layer, path)).toBe(true)
    expect(isLayerTimelineProperty(layer, modifierParameterPath(modifierId, 'objectIds'))).toBe(false)
    expect(isLayerTimelineProperty(layer, 'modifierStack.modifiers.0.settings.seed')).toBe(false)
    expect(sampleModifierParameter(modifierParameterChannel(layer, path)!, 3.6)).toBe(4)
    expect(sampleModifierParameter(modifierParameterChannel(layer, path)!, -2)).toBe(0)
    expect(() => upsertKeyframe(scene, scene.timelines[0].id, target, { id: 'invalid', timeMs: 0,
      value: 1.5, easing: { type: 'linear' } })).toThrow(/Invalid modifier key value/)
    const track: Track = { target, keyframes: [{ id: 'invalid', timeMs: 0, value: 1.5, easing: { type: 'linear' } }] }
    const invalid = { ...scene, timelines: [{ ...scene.timelines[0], tracks: [track] }] }
    expect(() => parseSceneJson(JSON.stringify(invalid), true)).toThrow(/Invalid modifier key value/)
  })
})
