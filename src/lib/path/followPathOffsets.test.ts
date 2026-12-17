import { describe, expect, it } from 'vitest'
import '../registry/bootstrap'
import { emptyScene, newBezierPathLayer, newBinding, newCircleLayer, newParameterWire, newTimeline } from '../defaults'
import { makeAddParameterWireCmd } from '../editor/commands-interactive'
import { makeNumericExpressionCommand } from '../editor/inputExpressions/NumericExpressionCommand'
import { makeSetPropertyExpressionCmd } from '../editor/inputExpressions/PropertyExpressionCommand'
import { listExpressionLayerRefs } from '../expression/properties/PropertyExpressionCapability'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { materializeLayerOverrides } from '../render/materializeOverrides'
import { prepareRenderFrame } from '../render/prepareRenderFrame'
import { evaluateBindings } from '../runtime/bindingEvaluator'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { readPropertyPath } from '../scene/properties/readPropertyPath'
import { writePropertyPath } from '../scene/properties/writePropertyPath'
import { StateMachineRuntime } from '../statemachine/StateMachineRuntime'
import { makeAddAnimationCmd } from '../timeline/addAnimationCommand'
import { prepareDynamicEdit } from '../timeline/authoring/dynamicEdit'
import { addableChannels } from '../timeline/authoring/keyableChannels'
import { prepareSetKey } from '../timeline/authoring/setKey'
import { upsertKeyframe } from '../timeline/keyframeOps'
import type { ChronoScene } from '../types'
import { describeWireChannels, makeWireRef } from '../wiring/WireAdmission'

const x = 'followPath.offsetX', y = 'followPath.offsetY'
const tx = 'layers.ball.' + x, ty = 'layers.ball.' + y

/** A pre-offset binding with a nonzero normal displacement and one shared guide. */
function fixture(): ChronoScene {
  const guide = { ...newBezierPathLayer(), id: 'curve', path: { closed: false, anchors: [
    { x: 0, y: 0, outX: 2, outY: 12 }, { x: 16, y: 0, inX: 14, inY: 12 },
  ] } }
  const ball = { ...newCircleLayer(), id: 'ball', followPath: { pathLayerId: guide.id, perpendicularOffset: -2 } }
  return { ...emptyScene(), layers: [guide, ball], timelines: [{ ...newTimeline(), id: 'tl' }] }
}

describe('Follow Path composition offsets', () => {
  it('publishes only bound axes and reads omitted components without modifying the scene', () => {
    const scene = fixture(), [guide, ball] = scene.layers
    for (const layer of [ball, guide]) for (const path of [x, y]) {
      const bound = layer === ball
      expect(readPropertyPath(layer, path)).toBe(bound ? 0 : undefined)
      expect(addableChannels(layer, new Set()).some(channel => channel.path === path)).toBe(bound)
      expect(listExpressionLayerRefs(layer).some(ref => ref.propertyPath === path)).toBe(bound)
      const { sources, targets } = describeWireChannels(scene, layer.id).layers[0]
      for (const refs of [sources, targets]) expect(refs.some(ref => ref.propertyPath === path)).toBe(bound)
    }
    const added = makeAddAnimationCmd('tl', ball.id, x, 25).execute(scene)
    expect(added.timelines[0].tracks[0].keyframes[0]).toMatchObject({ timeMs: 25, value: 0 })
    expect(ball.followPath).toEqual({ pathLayerId: 'curve', perpendicularOffset: -2 })
    expect(readPropertyPath({ ...ball, followPath: { ...ball.followPath, offsetY: undefined } }, y)).toBe(0)
  })

  it('keys only changed axes and interpolates signed pixels after a portable reopen', () => {
    const scene = fixture(), [guide, ball] = scene.layers
    const initial = prepareSetKey(scene, { timelineId: 'tl', layerIds: [ball.id], keyset: 'selected',
      selectedTargets: new Set([tx, ty]), timeMs: 0 }).command!.execute(scene)
    const next = writePropertyPath(ball, x, -40)
    const edit = prepareDynamicEdit(initial, ball, next, 'tl', 1000)!
    expect(edit.targets).toEqual([tx])
    const applied = edit.command!.execute(initial)
    const second = prepareDynamicEdit(applied, ball, writePropertyPath(ball, y, 11), 'tl', 1000)!
    expect(second.targets).toEqual([ty])
    const result = second.command!.execute(applied)
    const reopened = parseSceneJson(JSON.stringify(result), true)
    expect(prepareRenderFrame(reopened, 500).scene.layers[1].followPath)
      .toMatchObject({ offsetX: -20, offsetY: 5.5, perpendicularOffset: -2 })
    expect(result.layers[0]).toBe(guide)
    expect(result.layers[1]).toBe(ball)
    expect(edit.command!.undo(second.command!.undo(result))).toEqual(initial)
  })

  it('preserves the zero fallback in Linear Bindings and supports live and constant FX', () => {
    const scene = fixture()
    const binding = newBinding()
    binding.source = { type: 'layerProperty', layerId: 'ball', property: x }
    binding.target = { type: 'layerProperty', layerId: 'ball', property: y }
    binding.map.outputMin = -15
    expect(evaluateBindings([binding], new Map(), new Map(), scene).get(ty)).toBe(-15)
    const literal = makeNumericExpressionCommand(scene, 'ball', x, '-3 * 4').execute(scene)
    const live = makeSetPropertyExpressionCmd(literal, 'ball', y, {
      resultType: 'number', formula: 'dx + timeSec', timelineId: 'tl',
      sources: { dx: { layerId: 'ball', propertyPath: x, valueType: 'number' } },
    }).execute(literal)
    const frame = evaluateSceneFrame(live, 0, { timelineTimes: new Map([['tl', 500]]), timelineWeights: new Map([['tl', .5]]) })
    expect(frame.overrides.get(ty)).toBe(-5.75)
    expect(addableChannels(live.layers[1], new Set(), live).some(channel => channel.path === y)).toBe(false)
  })

  it('applies a state-entry parameter through a Wire without writing the path', () => {
    const scene = fixture()
    scene.parameters = [{ id: 'shift', name: 'Shift', type: 'number', defaultValue: 0 }]
    const wire = newParameterWire({ source: makeWireRef(scene, undefined, 'shift'), target: makeWireRef(scene, 'ball', y) })
    const applied = makeAddParameterWireCmd(wire).execute(scene)
    const machine = new StateMachineRuntime({ id: 'sm', name: 'Motion', initialStateId: 'rest', states: [
      { id: 'rest', name: 'Rest', timelineId: 'tl' },
      { id: 'go', name: 'Go', timelineId: 'tl', entryActions: [{ type: 'setParam', param: 'shift', value: -31 }] },
    ], transitions: [{ id: 'start', from: 'rest', to: 'go', trigger: 'start' }] })
    const actions = machine.dispatch('start', () => 0, 0)
    const frame = prepareRenderFrame(applied, 0, undefined, new Map(actions.map(action => [action.param!, action.value!])))
    expect(frame.scene.layers[1].followPath?.offsetY).toBe(-31)
    expect(frame.scene.layers[0]).toBe(scene.layers[0])
  })

  it('rejects invalid values and never constructs a path binding from a stale key', () => {
    const scene = fixture(), [guide, ball] = scene.layers
    expect(() => writePropertyPath(guide, x, 12, true)).toThrow(/Bind/)
    expect(() => writePropertyPath(ball, y, NaN)).toThrow(/finite/)
    expect(() => upsertKeyframe(scene, 'tl', tx, { id: 'bad', timeMs: 0, value: '12', easing: { type: 'linear' } })).toThrow(/finite/)
    expect(materializeLayerOverrides(ball, new Map([[ty, '40']]))).toBe(ball)
    expect(materializeLayerOverrides(guide, new Map([['layers.curve.' + x, 4], ['layers.curve.followPath.progress', .5]]))).toBe(guide)
  })
})
