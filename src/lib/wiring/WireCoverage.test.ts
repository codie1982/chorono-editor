import { describe, expect, it } from 'vitest'
import '../registry/bootstrap'
import { actionRegistry } from '../ai/ActionRegistry'
import { emptyScene, newParameterWire, newParticleEmitterLayer, newRectLayer, newSplineLayerFromPrimitive, newTimeline } from '../defaults'
import { assertDepth25DEditView } from '../depth25d/authoringView'
import { makeEditLayerEffectCmd } from '../editor/appearance/appearanceCommands'
import { makeAddParameterWireCmd } from '../editor/commands-interactive'
import { makeConfigureDepth25DCmd } from '../editor/depth25d/Depth25DActions'
import { prepareAddModifier } from '../editor/modifiers/commands'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { assertPlaybackCompatibility, webPlaybackRequirements } from '../player/PlaybackCompatibility'
import { RuntimeSceneCompiler } from '../export/runtime/RuntimeSceneCompiler'
import { bootstrapMCPActions } from '../mcp/actions'
import { runSafeScript } from '../mcp/sandbox'
import { modifierParameterPath } from '../modifiers/parameterAnimation'
import { ParticleBakeAdapter, createParticleBakeRecipe, isParticleBakeCurrent } from '../particles/bake/ParticleBakeAdapter'
import { ParticlePlaybackCodec } from '../particles/playback/ParticlePlaybackCodec'
import { ParticleSimulationSession } from '../particles/simulation/ParticleSimulationSession'
import { particleSceneDependencyHash } from '../particles/adapters/ParticleSceneDependencies'
import { ParticleSceneEnvironment } from '../particles/adapters/ParticleSceneEnvironment'
import { createParticleSimulation } from '../particles/simulation/createParticleSimulation'
import { withParticleSimulation } from '../particles/simulation/ParticleGraphEditing'
import { particleParameterPath } from '../particles/simulation/ParticleParameterChannels'
import { newStructuredGridMesh2DLayer } from '../registry/definitions/mesh2d/Mesh2DDefinition'
import { prepareRenderFrame } from '../render/prepareRenderFrame'
import { ResourceBudget } from '../resources/budget/ResourceBudget'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { StateMachineRuntime } from '../statemachine/StateMachineRuntime'
import type { ChronoScene, Layer, ParameterWire } from '../types'
import { describeWireChannels, makeWireRef } from './WireAdmission'
import { inspectWire } from './WirePreview'

function fixture(...layers: Layer[]): ChronoScene {
  const control = { ...newRectLayer(), id: 'control' }
  control.transform.x = 7
  return { ...emptyScene(), layers: [control, ...layers] }
}

function fromX(scene: ChronoScene, layerId: string, path: string): ParameterWire {
  return newParameterWire({ source: makeWireRef(scene, 'control', 'transform.x'),
    target: makeWireRef(scene, layerId, path), expression: 'source * 3' })
}

const open = (source: ChronoScene) => parseSceneJson(JSON.stringify(source))

describe('v0.6.0 Wire admission and playback', () => {
  it('wires Z and stable spline components through discovery, Undo and portable render preparation', () => {
    const spline = { ...newSplineLayerFromPrimitive('circle', { radius: 80 })!, id: 'spline' }
    const point = Object.values(spline.spline!.points)[0], path = 'spline.points.' + point.id + '.x'
    const scene = fixture(spline)
    const spatial = makeConfigureDepth25DCmd(scene, { layerId: 'spline', z: 9 }).execute(scene)
    const refs = describeWireChannels(spatial, spline.id).layers[0]
    expect(refs.sources.map(ref => ref.propertyPath)).toContain(path)
    expect(refs.targets.map(ref => ref.propertyPath)).toEqual(expect.arrayContaining([path, 'depth25d.z']))
    const z = fromX(spatial, spline.id, 'depth25d.z'), pointWire = fromX(spatial, spline.id, path)
    const command = makeAddParameterWireCmd(z)
    const wired = command.execute(spatial)
    expect(command.undo(wired)).toEqual(spatial)
    expect(() => assertDepth25DEditView(spatial, wired, 'flat2d')).toThrow(/Perspective/)
    expect(inspectWire(pointWire, wired)).toMatchObject({ value: 21, error: null })
    const rendered = prepareRenderFrame(open(makeAddParameterWireCmd(pointWire).execute(wired)), 0)
    expect(rendered.overrides.get('layers.spline.depth25d.z')).toBe(21)
    expect(rendered.index.get('spline')?.spline?.points[point.id].x).toBe(21)
  })

  it.each([
    ['zigZag', 'amplitudePx', () => newSplineLayerFromPrimitive('circle', { radius: 80 })!],
    ['meshUVMap', 'offsetX', newStructuredGridMesh2DLayer],
  ] as const)('wires the %s slot using the native channel and keeps editable source portable', (kind, field, makeLayer) => {
    const layer = makeLayer(), scene = fixture(layer)
    const { command, modifierId } = prepareAddModifier(scene, layer.id, kind)
    const configured = command.execute(scene), path = modifierParameterPath(modifierId, field)
    const wire = fromX(configured, layer.id, path)
    expect(inspectWire(wire, configured)).toMatchObject({ value: 21, error: null })
    const changed = open(makeAddParameterWireCmd(wire).execute(configured))
    const baseline = prepareRenderFrame(configured, 0).index.get(layer.id)
    const rendered = prepareRenderFrame(changed, 0)
    expect(rendered.overrides.get('layers.' + layer.id + '.' + path)).toBe(21)
    if (kind === 'zigZag') expect(rendered.index.get(layer.id)?.spline).not.toEqual(baseline?.spline)
    else {
      const before = baseline!.mesh2d!.geometry
      const x = before.positions.filter((_, index) => index % 2 === 0)
      expect(rendered.index.get(layer.id)?.mesh2d?.geometry.uvs[0]).toBeCloseTo(before.uvs[0] - 21 / (Math.max(...x) - Math.min(...x)))
    }
    expect(() => new RuntimeSceneCompiler().compile(changed)).toThrow(/wired modifier/)
  })

  it('wires typed colors and numeric effect slots independently of slot order', () => {
    const layer = { ...newRectLayer(), id: 'art' }, first = fixture(layer)
    const withBlur = makeEditLayerEffectCmd(first, 'art', { kind: 'add', id: 'blur', type: 'blur' }).execute(first)
    const scene = makeEditLayerEffectCmd(withBlur, 'art', { kind: 'add', id: 'glow', type: 'glow' }).execute(withBlur)
    const radius = fromX(scene, 'art', 'effectsChainById.blur.params.radius')
    const color = newParameterWire({ source: makeWireRef(scene, 'control', 'style.fill.color'),
      target: makeWireRef(scene, 'art', 'effectsChainById.glow.params.color'), expression: 'source' })
    expect(color.source.valueType).toBe('color')
    expect(inspectWire(color, scene).error).toBeNull()
    const wired = [radius, color].reduce((state, wire) => makeAddParameterWireCmd(wire).execute(state), scene)
    expect(() => assertDepth25DEditView(scene, wired, 'flat2d')).not.toThrow()
    const reorder = makeEditLayerEffectCmd(wired, 'art', { kind: 'move', id: 'blur', index: 1 })
    const reordered = open(reorder.execute(wired))
    const drawn = prepareRenderFrame(reordered, 0).index.get('art')?.effectsChain
    expect(drawn?.map(effect => effect.id)).toEqual(['glow', 'blur'])
    expect(drawn?.[1].params.radius).toBe(21)
    const playbackRequirements = webPlaybackRequirements(reordered)
    expect(playbackRequirements.features).toContain('typed-wire-properties-v1')
    expect(() => assertPlaybackCompatibility({ playbackRequirements })).toThrow(/typed-wire-properties-v1/)
    expect(drawn?.[0].params.color).not.toEqual(reordered.layers[1].effectsChain?.[0].params.color)
    expect(() => makeEditLayerEffectCmd(reordered, 'art', { kind: 'remove', id: 'blur' })).toThrow(/linked appearance/)
  })

  it('shares Wire samples across fixed-step preview and baked playback and invalidates a stale bake', async () => {
    const defaults = createParticleSimulation('graph')
    const source = { ...defaults, settings: { ...defaults.settings, stepHz: 10, durationSeconds: 1 } }
    const emitter = withParticleSimulation({ ...newParticleEmitterLayer(), id: 'emitter' }, source)
    const path = particleParameterPath('emit', 'rate')
    const original = fixture(emitter), timeline = { ...newTimeline(), id: 'control-clock', durationMs: 1000, loop: false,
      tracks: [{ target: 'layers.control.transform.x', keyframes: [
        { id: 'start', timeMs: 0, value: 7, easing: { type: 'linear' as const } },
        { id: 'end', timeMs: 1000, value: 11, easing: { type: 'linear' as const } },
      ] }] }
    const scene = { ...original, timelines: [timeline] }
    const wire = fromX(scene, emitter.id, path)
    const wired = makeAddParameterWireCmd(wire).execute(scene)
    const env = new ParticleSceneEnvironment(wired, emitter.id, source, new ResourceBudget({ maxBytes: 1024 * 1024 }))
    try {
      expect(env.sampleParameters?.(0.5).get('emit')?.rate).toBe(27)
      expect(inspectWire(wire, wired, undefined, undefined, 500).value).toBe(27)
      const frame = evaluateSceneFrame(wired, 500, { baseOverrides: new Map([['layers.control.transform.x', 99]]) })
      expect(frame.overrides.get('layers.emitter.' + path)).toBe(27)
      expect(env.dependencyHash).not.toBe(particleSceneDependencyHash(scene, source, emitter.id))
    } finally { env.dispose() }
    const layer = wired.layers[1], budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 })
    const live = new ParticleSimulationSession(budget)
    const recipe = createParticleBakeRecipe(wired, layer, 0, 5, 1024 * 1024)
    expect(isParticleBakeCurrent(scene, recipe)).toBe(false)
    try {
      const atHalf = await live.prepareFrame(wired, layer, 500)
      // Five left-endpoint ticks integrate (21 + 22.2 + 23.4 + 24.6 + 25.8) * .1.
      expect(atHalf.particles).toHaveLength(11)
      const bake = await new ParticleBakeAdapter(wired, budget).prepare(recipe, {
        signal: new AbortController().signal, reportProgress: () => {},
      })
      try {
        const clip = await new ParticlePlaybackCodec().decode(bake.withEncodedBytes(bytes => bytes.slice(0)))
        expect(clip.frame(5)).toEqual(atHalf)
      } finally { bake.release() }
    } finally { live.dispose() }
    expect(budget.getSnapshot().chargedBytes).toBe(0)
    const stateOwned = { ...wired, stateMachines: [{ id: 'machine', name: 'Playback', initialStateId: 'idle',
      states: [{ id: 'idle', name: 'Idle', timelineId: timeline.id }], transitions: [] }] }
    expect(inspectWire(wire, stateOwned).error).toMatch(/state-owned/)
  })

  it('routes the same typed channel through MCP, QuickJS and a state-entry parameter action', async () => {
    const art = { ...newRectLayer(), id: 'art' }, base = fixture(art)
    const scene = makeEditLayerEffectCmd(base, art.id, { kind: 'add', id: 'blur', type: 'blur' }).execute(base)
    scene.parameters = [{ id: 'amount', name: 'Amount', type: 'number', defaultValue: 7 }]
    const path = 'effectsChainById.blur.params.radius', timeline = { ...newTimeline(), id: 'state-timeline' }
    scene.timelines = [timeline]
    await bootstrapMCPActions()
    const catalogue = actionRegistry.get('list_wire_parameters')!.read!({ layerId: art.id }, scene)
    expect(JSON.parse(catalogue as string).layers[0].targets).toContainEqual(makeWireRef(scene, art.id, path))
    const cmd = actionRegistry.get('add_parameter_wire')!.toCommand!({
      id: 'mcp-wire', sourceProperty: 'amount', targetLayerId: art.id, targetProperty: path, expression: 'source * 3',
    }, scene)!
    const viaMcp = cmd.execute(scene)
    const viaScript = await runSafeScript(`
      const target = scene.wireParameters('art').layers[0].targets.find(ref => ref.propertyPath === '${path}');
      scene.wire('amount', target.propertyPath, 'source * 3', {targetLayerId: target.layerId});
    `, scene)
    expect(viaScript.scene.parameterWires?.[0]).toMatchObject({ source: viaMcp.parameterWires?.[0].source, target: viaMcp.parameterWires?.[0].target })
    const machine = new StateMachineRuntime({ id: 'sm', name: 'States', initialStateId: 'idle', states: [
      { id: 'idle', name: 'Idle', timelineId: timeline.id },
      { id: 'go', name: 'Go', timelineId: timeline.id, entryActions: [{ type: 'setParam', param: 'amount', value: 11 }] },
    ], transitions: [{ id: 'go', from: 'idle', to: 'go', trigger: 'go' }] })
    const actions = machine.dispatch('go', () => 7, 0)
    const frame = evaluateSceneFrame(viaScript.scene, 0, { paramValues: new Map(actions.map(action => [action.param!, action.value!])) })
    expect(frame.overrides.get('layers.art.' + path)).toBe(33)
    const invalid = actionRegistry.get('edit_entity')!.toCommand!({ collection: 'parameterWires',
      operation: 'update', id: 'mcp-wire', value: { target: { layerId: 'art', propertyPath: 'id', valueType: 'string' } } }, viaMcp)!
    expect(() => invalid.execute(viaMcp)).toThrow(/Wire target/)
  })
})
