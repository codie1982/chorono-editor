import { editMotionBlurBake } from '../../editor/commands-motionblur'
import { ExpressionBakeReview, type ExpressionRequest } from '../../editor/inputExpressions/ExpressionBakeReview'
import { makeAssetCollectionCmd, type CollectionEdit } from '../../editor/commands-asset-collections'
import { describeWireChannels, makeWireRef } from '../../wiring/WireAdmission'
import { assertScript2DPath, isScript2DPath } from '../validation/Script2DScope'
import { makeEditViewportHelperCmd, measureViewport, type MeasurementQuery, type ViewportHelperEdit } from '../../editor/guides/measurementCommands'
import { makePhysicsWorldActionCommand, readPhysicsWorld } from '../../editor/physics/PhysicsWorldActions'
import { inspectFractureManifest } from '../../fracture/manifestInspection'
import { makeSimulationFamilyCommand } from '../../editor/physics/SimulationFamilyActions'
import type { PhysicsWorldEdit } from '../../physics/worldAuthoring'
import { makeUpdateCompositionCmd } from '../../editor/commands-composition'
import { makeConfigureDepth25DSourceCmd, type ConfigureDepth25DSource } from '../../editor/depth25d/Depth25DActions'
// ── SceneAPI (BL-76) ──────────────────────────────────────────────────────────
// The `scene` object exposed to authoring scripts. Wraps the existing command
// system so script edits get full undo/redo + scene consistency for free.
//
// Designed mode-agnostic: a future Game Engine mode can expose the same shape
// with its own object kinds + handle type (see arch_scripting_event_system memo).

import type { ScriptHost } from '../types'
import type {
  StateMachineDefinition, SceneParameter, SceneParameterType, SceneParameterValue,
  Trigger, TriggerEventType, TriggerActionType, ParameterWire, ParameterValueType,
  ChronoScene, Layer, Binding, Asset,
} from '../../types'
import { LayerHandle, type ApiContext } from './LayerHandle'
import { StateMachineHandle } from './StateMachineHandle'
import { TimelineHandle } from './TimelineHandle'
import { makeAddTimelineCmd, makeDeleteTimelineCmd } from '../../editor/commands-timeline'
import type { AuthoringHints } from '../../types/authoring'
import { cloneTimeline } from '../../timeline/cloneTimeline'
import type { Composition, Timeline } from '../../types'
import { makeAddLayerCmd, makeDeleteLayerCmd } from '../../editor/commands-layer'
import { makeAddStateMachineCmd } from '../../editor/commands-statemachine'
import {
  makeAddParamCmd, makeAddTriggerCmd, makeAddParameterWireCmd,
} from '../../editor/commands-interactive'
import { makeCloneCmd } from '../../editor/commands-clone'
import { arrayPlacedLayers, clonePlacedLayers, mirrorPlacedLayers, type MirrorOrigin, type PlacementTiming } from '../../editor/placement/placementCommands'
import type { FlatArrayParams } from '../../array/buildArraySettings'
import type { CloneMode } from '../../clone/CloneTypes'
import { pathFromPoints } from '../../types/path'
import type { SplineGeneratorParams, SplinePrimitiveKind } from '../../types'
import {
  nextSMId, newBezierPathLayer, newMotionPathLayer, newSplineLayerFromPrimitive, newAudioLayer,
} from '../../defaults'
import { buildEmitterLayer, type EmitterLayerOptions } from '../../particles/buildEmitterLayer'
import { layerRegistry } from '../../registry'
import { copyScriptData } from './scriptData'
import { makeScriptEntityEditCmd, type ScriptEntityCollection, type ScriptEntityOperation } from './entityCommands'
import { makeAddAudioClipCmd, type AddAudioClipOptions } from '../../editor/commands-audio'
import { ExplorerAPI } from './ExplorerAPI'
import { listScriptParticlePresets } from './ParticleHandle'
import { ScriptSourceHost } from '../validation/ScriptSourceHost'
import { scriptAddRigBone, scriptAddRigIKTarget, type ScriptRigBoneOptions, type ScriptRigTargetOptions } from './rig2d'

/** Trusted composition option for native MCP command adapters only. It is not
 * a SceneAPI method/script argument. Native boxed-3D tools keep their published
 * capability; both actual script engines always use the default 2D boundary. */
export interface SceneAPIHostOptions { readonly nativeCommandAdapter?: boolean }

export interface TriggerScriptOptions {
  layerId?: string
  timelineId?: string
  paramId?: string
  paramValue?: SceneParameterValue
  label?: string
}

export interface WireScriptOptions {
  sourceLayerId?: string
  targetLayerId?: string
  valueType?: ParameterValueType
  sourceValueType?: ParameterValueType
  targetValueType?: ParameterValueType
  name?: string
  blendMode?: 'override' | 'add'
  enabled?: boolean
  clamp?: ParameterWire['clamp']
}

let scriptInteractiveSeq = 0
const scriptUid = (p: string) => `${p}_script_${Date.now()}_${++scriptInteractiveSeq}`

export interface SceneAPI {
  snapshot(): ChronoScene
  readonly explorer: ExplorerAPI
  readonly particlePresets: ReturnType<typeof listScriptParticlePresets>
  readonly assets: Asset[]
  readonly assetCollections: NonNullable<ChronoScene['assetCollections']>
  readonly parameters: SceneParameter[]
  readonly triggers: Trigger[]
  readonly bindings: Binding[]
  readonly parameterWires: ParameterWire[]
  readonly stateMachines: StateMachineDefinition[]
  readonly initialState: ChronoScene['initialState']
  editAssetCollection(edit: CollectionEdit): string
  setInitialState(value: ChronoScene['initialState']): void
  editEntity(collection: ScriptEntityCollection, operation: ScriptEntityOperation, id: string, value?: Record<string, unknown>): void
  /** Read/update validated composition settings in px/ms/FPS. Optional timelineId
   * synchronizes only its duration when composition duration changes. Omission
   * keeps legacy metadata-only behavior; FPS never retimes existing keys. */
  composition(patch?: Partial<Composition>, options?: { timelineId?: string }): Composition
  /** Edit authored 2.5D settings, camera, depth and explicit spatial keys. */
  configureDepth25D(options: ConfigureDepth25DSource): void
  readonly timelines: Timeline[]
  createTimeline(options: { id: string; durationMs?: number; loop?: boolean; autoplay?: boolean }): TimelineHandle
  timeline(id: string): TimelineHandle
  useTimeline(id: string): TimelineHandle
  deleteTimeline(id: string): void
  cloneTimeline(id: string, newId: string): TimelineHandle
  /** Create a layer of the given kind (e.g. 'rect', 'circle', 'text'). */
  add(kind: string): LayerHandle
  /** Find the first layer with the given name. */
  find(name: string): LayerHandle | null
  /** Get a layer handle by id. */
  get(id: string): LayerHandle | null
  /** All layers as handles (read-only snapshot). */
  readonly layers: LayerHandle[]
  /** Delete a layer. */
  remove(handle: LayerHandle): void
  /** Create a state machine. Add states/transitions via the returned handle. */
  addStateMachine(name?: string): StateMachineHandle
  stateMachine(id: string): StateMachineHandle
  removeStateMachine(id: string): void
  audioClip(assetId: string, options?: Omit<AddAudioClipOptions, 'layer' | 'preserveDuration'>): LayerHandle
  /** Add a particle emitter from a preset (confetti, fire, snow…). */
  addEmitter(preset?: string, opts?: Omit<EmitterLayerOptions, 'preset'>): LayerHandle
  /** Duplicate a layer N times. Returns handles to the new clones. */
  clone(handle: LayerHandle, count?: number, opts?: { offsetX?: number; offsetY?: number; mode?: CloneMode; timelineId?: string }): LayerHandle[]
  /** Lay out copies of a layer in a pattern. Returns handles to the new copies. */
  array(source: LayerHandle | readonly string[], opts: FlatArrayParams, options?: PlacementTiming & { timelineId?: string }): LayerHandle[]
  measure(query: MeasurementQuery): ReturnType<typeof measureViewport>
  applyExpressionBake(previewId: string): void
  editMotionBlurBake(layerId: string, operation: 'bake' | 'unbake'): void
  previewExpressionBake(request: ExpressionRequest): ReturnType<ExpressionBakeReview['preview']>
  editViewportHelpers(operation: ViewportHelperEdit): void
  /** Read the persisted Physics Scene or null. */
  physicsWorld(): ReturnType<typeof readPhysicsWorld>
  /** Read one detached page of an applied fracture generation. */
  inspectFractureGeometry(input: Parameters<typeof inspectFractureManifest>[1]): ReturnType<typeof inspectFractureManifest>
  /** Apply one reversible, validated Physics Scene edit. */
  editPhysicsWorld(operation: PhysicsWorldEdit): void
  editPhysicsSimulation(operation: unknown): void
  cloneLayers(ids: readonly string[], options?: { count?: number; mode?: CloneMode; offsetX?: number; offsetY?: number; timelineIds?: readonly string[]; duplicateAnimation?: boolean }): LayerHandle[]
  mirror(ids: readonly string[], axes: readonly MirrorOrigin[], options?: PlacementTiming): LayerHandle[]
  /** Add a bezier path layer from [x,y] points. Returns the path handle. */
  addPath(points: [number, number][], opts?: { closed?: boolean; role?: 'visual' | 'motion'; x?: number; y?: number; name?: string }): LayerHandle
  /** Add an editable spline primitive (circle/rect/ellipse/arc/donut/ngon/star/line). */
  addSpline(kind: SplinePrimitiveKind, params: SplineGeneratorParams, opts?: { x?: number; y?: number; name?: string }): LayerHandle | null
  /** Draw a 2D bone between composition points, or extend a driver at its evaluated tip. */
  addRigBone(options: ScriptRigBoneOptions): LayerHandle
  /** Create the goal for two consecutive bones and bind IK. Returns the goal handle. */
  addRigIKTarget(options: ScriptRigTargetOptions): LayerHandle
  /** Add a scene parameter. Returns the parameter id. */
  addParam(id: string, defaultValue?: SceneParameterValue, opts?: { type?: SceneParameterType; name?: string; min?: number; max?: number }): string
  /** Add an event→action trigger. */
  addTrigger(eventType: TriggerEventType, actionType: TriggerActionType, opts?: TriggerScriptOptions): string
  /** Discover typed source and target paths from the current scene. */
  wireParameters(layerId?: string): ReturnType<typeof describeWireChannels>
  /** Add an expression wire from a source property to a layer property. */
  wire(sourceProperty: string, targetProperty: string, expression: string, opts?: WireScriptOptions): string
  updateParam(id: string, patch: Partial<Omit<SceneParameter, 'id'>>): void
  removeParam(id: string): void
  updateTrigger(id: string, patch: Partial<Omit<Trigger, 'id'>>): void
  removeTrigger(id: string): void
  updateWire(id: string, patch: Partial<Omit<ParameterWire, 'id'>>): void
  removeWire(id: string): void
  addBinding(binding: Binding): string
  updateBinding(id: string, patch: Partial<Omit<Binding, 'id'>>): void
  removeBinding(id: string): void
  /** Append a line to the script output console. */
  log(...args: unknown[]): void
}

/**
 * Build the `scene` API object for one script run.
 * @param host       bridge to editor (getScene + applyCommand)
 * @param collectLog sink for scene.log() output
 * @param options   internal native-command composition; scripts cannot set it
 * @returns Fresh facade borrowing host; no runtime resources require disposal.
 */
export function createSceneAPI(
  host: ScriptHost,
  collectLog: (line: string) => void,
  options: SceneAPIHostOptions = {},
): SceneAPI {
  if (!options.nativeCommandAdapter) host = new ScriptSourceHost(host)
  const expressionReview = new ExpressionBakeReview()
  let activeTimelineId: string | undefined
  function uniqueLayer<T extends { id: string }>(layer: T): T {
    while (host.getScene().layers.some(l => l.id === layer.id)) layer = { ...layer, id: scriptUid('layer') }
    return layer
  }
  const ctx: ApiContext = {
    host,
    nativeCommandAdapter: options.nativeCommandAdapter,
    resolveTimelineId: () => activeTimelineId ?? host.getScene().timelines[0]?.id,
  }
  const explorer = new ExplorerAPI(ctx)
  const editEntity: SceneAPI['editEntity'] = (collection, operation, id, value) => host.applyCommand(makeScriptEntityEditCmd(collection, operation, id, value))
  const resolveTimeline = (id?: string) => {
    const resolved = id ?? ctx.resolveTimelineId()
    const timeline = host.getScene().timelines.find(item => item.id === resolved)
    if (id !== undefined && !timeline) throw new Error(`Timeline '${id}' not found`)
    return timeline ?? null
  }

  return {
    snapshot: () => copyScriptData(host.getScene()),
    get explorer() { return explorer },
    get particlePresets() { return listScriptParticlePresets() },
    get assets() { return copyScriptData(host.getScene().assets) },
    get assetCollections() { return copyScriptData(host.getScene().assetCollections ?? []) },
    get parameters() { return copyScriptData(host.getScene().parameters) },
    get triggers() { return copyScriptData(host.getScene().triggers) },
    get bindings() { return copyScriptData(host.getScene().bindings) },
    get parameterWires() { return copyScriptData(host.getScene().parameterWires ?? []) },
    get stateMachines() { return copyScriptData(host.getScene().stateMachines ?? []) },
    get initialState() { return copyScriptData(host.getScene().initialState) },
    /** Return the collection ID so a script can reuse a new collection immediately. */
    editAssetCollection(edit) {
      const scene = host.getScene()
      const command = makeAssetCollectionCmd(scene, copyScriptData(edit))
      if (command.execute(scene) !== scene) host.applyCommand(command)
      return command.collectionId
    },
    setInitialState(value) {
      const previous = host.getScene().initialState
      const next = copyScriptData(value)
      host.applyCommand({ label: 'Script initial state', execute: scene => ({ ...scene, initialState: next }), undo: scene => ({ ...scene, initialState: previous }) })
    },
    editEntity,
    updateParam: (id, patch) => editEntity('parameters', 'update', id, patch),
    removeParam: id => editEntity('parameters', 'remove', id),
    updateTrigger: (id, patch) => editEntity('triggers', 'update', id, patch),
    removeTrigger: id => editEntity('triggers', 'remove', id),
    updateWire: (id, patch) => editEntity('parameterWires', 'update', id, patch),
    removeWire: id => editEntity('parameterWires', 'remove', id),
    addBinding(binding) { editEntity('bindings', 'add', binding.id, binding as unknown as Record<string, unknown>); return binding.id },
    updateBinding: (id, patch) => editEntity('bindings', 'update', id, patch),
    removeBinding: id => editEntity('bindings', 'remove', id),
    stateMachine(id) {
      if (!host.getScene().stateMachines?.some(machine => machine.id === id)) throw new Error(`State machine '${id}' not found`)
      return new StateMachineHandle(id, ctx)
    },
    removeStateMachine: id => editEntity('stateMachines', 'remove', id),
    audioClip(assetId, options = {}) {
      const asset = host.getScene().assets.find(item => item.id === assetId && item.type === 'audio')
      if (!asset) throw new Error('Audio source was not found.')
      const layer = newAudioLayer(asset.id, asset.durationMs)
      host.applyCommand(makeAddAudioClipCmd(asset, { ...options, layer, timelineId: options.timelineId ?? ctx.resolveTimelineId() }))
      return new LayerHandle(options.layerId ?? layer.id, ctx)
    },
    composition(patch, options = {}) {
      const prev = host.getScene().composition
      if (patch) host.applyCommand(makeUpdateCompositionCmd({ ...prev, ...patch }, { ...options, label: 'Script composition' }))
      return copyScriptData(host.getScene().composition)
    },
    get timelines() { return copyScriptData(host.getScene().timelines) },
    createTimeline(options) {
      if (!options.id || host.getScene().timelines.some(t => t.id === options.id)) throw new Error('Timeline id must be unique')
      host.applyCommand(makeAddTimelineCmd({ id: options.id, durationMs: options.durationMs ?? host.getScene().composition.durationMs, loop: options.loop ?? false, autoplay: options.autoplay ?? false, tracks: [], layerIds: [] }))
      return new TimelineHandle(options.id, ctx)
    },
    timeline(id) {
      if (!host.getScene().timelines.some(t => t.id === id)) throw new Error(`Timeline '${id}' not found`)
      return new TimelineHandle(id, ctx)
    },
    useTimeline(id) {
      if (!host.getScene().timelines.some(t => t.id === id)) throw new Error(`Timeline '${id}' not found`)
      activeTimelineId = id
      return new TimelineHandle(id, ctx)
    },
    deleteTimeline(id) {
      const timeline = host.getScene().timelines.find(t => t.id === id)
      if (!timeline) throw new Error(`Timeline '${id}' not found`)
      if (host.getScene().stateMachines?.some(sm => sm.states.some(s => s.timelineId === id))) throw new Error('Timeline is referenced by a state machine')
      host.applyCommand(makeDeleteTimelineCmd(timeline))
      if (activeTimelineId === id) activeTimelineId = undefined
    },
    cloneTimeline(id, newId) {
      const copies: NonNullable<AuthoringHints['copies']>[number][] = []
      const timeline = cloneTimeline(host.getScene(), id, newId, copies)
      host.applyCommand({ ...makeAddTimelineCmd(timeline), authoring: { copies } })
      return new TimelineHandle(newId, ctx)
    },
    add(kind: string): LayerHandle {
      const def = layerRegistry.get(kind)
      if (!def) {
        throw new Error(
          `Unknown layer kind '${kind}'. Try: rect, circle, text, image…`,
        )
      }
      const layer = uniqueLayer(def.createDefault())
      host.applyCommand(makeAddLayerCmd(layer))
      return new LayerHandle(layer.id, ctx)
    },

    find(name: string): LayerHandle | null {
      const layer = host.getScene().layers.find((l) => l.name === name)
      return layer ? new LayerHandle(layer.id, ctx) : null
    },

    get(id: string): LayerHandle | null {
      const layer = host.getScene().layers.find((l) => l.id === id)
      return layer ? new LayerHandle(layer.id, ctx) : null
    },

    get layers(): LayerHandle[] {
      return host.getScene().layers.map((l) => new LayerHandle(l.id, ctx))
    },

    remove(handle: LayerHandle): void {
      const layer = host.getScene().layers.find((l) => l.id === handle.id)
      if (layer) host.applyCommand(makeDeleteLayerCmd(layer))
    },

    addStateMachine(name?: string): StateMachineHandle {
      const id = nextSMId()
      const sm: StateMachineDefinition = {
        id, name: name ?? id, initialStateId: '', states: [], transitions: [],
      }
      host.applyCommand(makeAddStateMachineCmd(sm))
      return new StateMachineHandle(id, ctx)
    },

    addEmitter(preset?: string, opts?: Omit<EmitterLayerOptions, 'preset'>): LayerHandle {
      const layer = uniqueLayer(buildEmitterLayer({ ...opts, preset }))
      host.applyCommand(makeAddLayerCmd(layer))
      return new LayerHandle(layer.id, ctx)
    },

    clone(handle, count = 1, opts): LayerHandle[] {
      const source = host.getScene().layers.find((l) => l.id === handle.id)
      if (!source) return []
      const cmd = makeCloneCmd({
        source, count,
        ...(opts?.offsetX != null ? { offsetX: opts.offsetX } : {}),
        ...(opts?.offsetY != null ? { offsetY: opts.offsetY } : {}),
        ...(opts?.mode ? { mode: opts.mode } : {}),
        timeline: resolveTimeline(opts?.timelineId),
        allLayers: host.getScene().layers,
      })
      host.applyCommand(cmd)
      return cmd.result.suggestedSelection.map((id) => new LayerHandle(id, ctx))
    },

    array(source, opts, options = {}): LayerHandle[] {
      if (options.timelineIds !== undefined && options.timelineId !== undefined) throw new Error('Use either timelineId or timelineIds.')
      const timeline = options.timelineId !== undefined || source instanceof LayerHandle ? resolveTimeline(options.timelineId) : null
      const ids = source instanceof LayerHandle ? [source.id] : source
      const timelineIds = options.timelineIds ?? (source instanceof LayerHandle || options.timelineId !== undefined ? (timeline ? [timeline.id] : []) : undefined)
      const cmd = arrayPlacedLayers(host.getScene(), ids, opts, { ...options, timelineIds, legacySingle: source instanceof LayerHandle && options.timelineIds === undefined })
      if (!cmd) return []
      host.applyCommand(cmd)
      return cmd.result.suggestedSelection.map(id => new LayerHandle(id, ctx))
    },

    measure: query => measureViewport(host.getScene(), query),
    physicsWorld: () => copyScriptData(readPhysicsWorld(host.getScene())),
    inspectFractureGeometry: input => copyScriptData(inspectFractureManifest(host.getScene(), input)),
    editPhysicsWorld: operation => host.applyCommand(makePhysicsWorldActionCommand(operation)),
    editPhysicsSimulation: operation => host.applyCommand(makeSimulationFamilyCommand(host.getScene(), operation)),
    applyExpressionBake: previewId => host.applyCommand(expressionReview.consume(host.getScene(), previewId)),
    editMotionBlurBake: (id, operation) => host.applyCommand(editMotionBlurBake(host.getScene(), id, operation)),
    previewExpressionBake: request => expressionReview.preview(host.getScene(), request),
    editViewportHelpers: operation => host.applyCommand(makeEditViewportHelperCmd(host.getScene(), operation)),
    configureDepth25D: options => host.applyCommand(makeConfigureDepth25DSourceCmd(host.getScene(), options)),

    cloneLayers(ids, options = {}): LayerHandle[] {
      const cmd = clonePlacedLayers(host.getScene(), { sourceIds: ids, ...options })
      host.applyCommand(cmd)
      return cmd.result.suggestedSelection.map(id => new LayerHandle(id, ctx))
    },

    mirror(ids, axes, options = {}): LayerHandle[] {
      const cmd = mirrorPlacedLayers(host.getScene(), ids, axes, options)
      host.applyCommand(cmd)
      return cmd.result.suggestedSelection.map(id => new LayerHandle(id, ctx))
    },

    addPath(points, opts): LayerHandle {
      const base = opts?.role === 'motion' ? newMotionPathLayer() : newBezierPathLayer()
      const layer = uniqueLayer({
        ...base,
        ...(opts?.name ? { name: opts.name } : {}),
        transform: { ...base.transform, x: opts?.x ?? base.transform.x, y: opts?.y ?? base.transform.y },
        path: pathFromPoints(points, opts?.closed ?? false),
      })
      host.applyCommand(makeAddLayerCmd(layer))
      return new LayerHandle(layer.id, ctx)
    },

    addSpline(kind, params, opts): LayerHandle | null {
      const base = newSplineLayerFromPrimitive(kind, params)
      if (!base) return null
      const layer = uniqueLayer({
        ...base,
        ...(opts?.name ? { name: opts.name } : {}),
        transform: { ...base.transform, x: opts?.x ?? base.transform.x, y: opts?.y ?? base.transform.y },
      })
      host.applyCommand(makeAddLayerCmd(layer))
      return new LayerHandle(layer.id, ctx)
    },

    addRigBone: options => new LayerHandle(scriptAddRigBone(ctx, options), ctx),
    addRigIKTarget: options => new LayerHandle(scriptAddRigIKTarget(ctx, options), ctx),

    addParam(id, defaultValue, opts): string {
      const type: SceneParameterType = opts?.type
        ?? (typeof defaultValue === 'boolean' ? 'boolean'
          : typeof defaultValue === 'string' ? 'string' : 'number')
      const param: SceneParameter = {
        id, name: opts?.name ?? id, type,
        defaultValue: defaultValue ?? (type === 'number' ? 0 : type === 'boolean' ? false : ''),
        ...(type === 'number' && opts?.min != null ? { min: opts.min } : {}),
        ...(type === 'number' && opts?.max != null ? { max: opts.max } : {}),
      }
      editEntity('parameters', 'add', id, param as unknown as Record<string, unknown>)
      return id
    },

    addTrigger(eventType, actionType, opts): string {
      const trigger: Trigger = {
        id: scriptUid('trigger'),
        ...(opts?.label ? { label: opts.label } : {}),
        event: { type: eventType, ...(opts?.layerId ? { layerId: opts.layerId } : {}), ...(opts?.timelineId ? { timelineId: opts.timelineId } : {}) },
        actions: [{
          type: actionType,
          ...(opts?.timelineId ? { timelineId: opts.timelineId } : {}),
          ...(opts?.paramId ? { paramId: opts.paramId } : {}),
          ...(opts?.paramValue != null ? { paramValue: opts.paramValue } : {}),
        }],
      }
      host.applyCommand(makeAddTriggerCmd(trigger))
      return trigger.id
    },

    wireParameters(layerId) {
      const catalogue = describeWireChannels(host.getScene(), layerId)
      if (options.nativeCommandAdapter) return catalogue
      const allowed = (ref: { propertyPath: string }) => isScript2DPath(ref.propertyPath)
      return { ...catalogue, layers: catalogue.layers.map(layer => ({ ...layer,
        sources: layer.sources.filter(allowed), targets: layer.targets.filter(allowed) })) }
    },

    wire(sourceProperty, targetProperty, expression, opts): string {
      if (!options.nativeCommandAdapter) {
        if (opts?.sourceLayerId) assertScript2DPath(sourceProperty)
        if (opts?.targetLayerId) assertScript2DPath(targetProperty)
      }
      const scene = host.getScene()
      const now = Date.now()
      const wire: ParameterWire = {
        id: scriptUid('wire'),
        ...(opts?.name ? { name: opts.name } : {}),
        enabled: opts?.enabled ?? true,
        source: makeWireRef(scene, opts?.sourceLayerId, sourceProperty, opts?.sourceValueType ?? opts?.valueType),
        target: makeWireRef(scene, opts?.targetLayerId, targetProperty, opts?.targetValueType ?? opts?.valueType),
        expression,
        blendMode: opts?.blendMode ?? 'override',
        ...(opts?.clamp ? { clamp: { ...opts.clamp } } : {}),
        createdAt: now, updatedAt: now,
      }
      host.applyCommand(makeAddParameterWireCmd(wire))
      return wire.id
    },

    log(...args: unknown[]): void {
      collectLog(
        args
          .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
          .join(' '),
      )
    },
  }
}
