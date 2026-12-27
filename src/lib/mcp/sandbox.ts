import { modelCapacity } from '../resources/modelLimits'
import { SPLINE_SCRIPT_SURFACE } from '../script/api/splineSurface'
import { rigBoneScriptMethods } from '../script/api/rig2d'
import { commandAuthoringHints } from '../editor/authoring/AuthoringCommand'
import { AuthoringHintCollector } from '../editor/authoring/AuthoringHints'
import { getQuickJS } from 'quickjs-emscripten'
import type { ChronoScene } from '../types'
import { createSceneAPI } from '../script/api/SceneAPI'
import { LayerHandle } from '../script/api/LayerHandle'
import { TimelineHandle } from '../script/api/TimelineHandle'
import { StateMachineHandle } from '../script/api/StateMachineHandle'
import type { ScriptBakeRequest } from './bake/ScriptBakeRequest'
import { desktopTool, type DesktopRequest } from './desktopRequests'
import type { ScriptParticleHostRequest } from './particles/ScriptParticleHostRequest'
import { assertCloneBudget, assertOperation, assertScene, LIMITS } from './protocol'
import { isColorTarget } from '../animation/typedValues'

const facade = `
(() => {
  const invoke = __choronoInvoke;
  delete globalThis.__choronoInvoke;
  const call = (op, ...args) => {
    const payload = JSON.stringify({op, args}, (key, value) => {
      const type = typeof value;
      if (type === 'function' || type === 'symbol' || type === 'bigint' || (type === 'number' && !Number.isFinite(value))) throw new Error('Script arguments must be finite JSON values; functions, symbols and bigint are unsupported.');
      return value;
    });
    const result = JSON.parse(invoke(payload));
    if (result.error) throw new Error(result.error);
    return result.value;
  };
  class Layer {
    constructor(id) { this.id = id; }
    get data() { return call('layer.get', this.id, 'data'); }
    get particles() { return new Particles(this.id); }
    get spline() { return new Spline(this.id); }
    geometry2d(...args) { return call('layer.method', this.id, 'geometry2d', ...args); }
    rig2d(...args) { return call('layer.method', this.id, 'rig2d', ...args); }
    get(path) { return call('layer.method', this.id, 'get', path); }
    set(patch) { call('layer.method', this.id, 'set', patch); return this; }
    patch(patch) { call('layer.method', this.id, 'patch', patch); return this; }
    parent(parent) { call('layer.method', this.id, 'parent', parent == null ? null : typeof parent === 'string' ? parent : parent.id); return this; }
    splitAudio(...args) { return new Layer(call('layer.method', this.id, 'splitAudio', ...args)); }
  }
  for (const property of ['pos','opacity','rotation','scale','size','fill','text','cornerRadius','blendMode','name','type']) {
    Object.defineProperty(Layer.prototype, property, { get() { return call('layer.get', this.id, property); }, set(value) { call('layer.set', this.id, property, value); } });
  }
  for (const method of ['font','stroke','shapeParam','interactive','followPath','editEffect','editMask','assignImage', 'setSplineDimension','configureParticles','key','audioGain','audioFades','moveAudio','trimAudio']) {
    Layer.prototype[method] = function(...args) { call('layer.method', this.id, method, ...args); return this; };
  }
  class Timeline {
    constructor(id) { this.id = id; }
    get data() { return call('timeline.data', this.id); }
    key(layer, ...args) { call('timeline.method', this.id, 'key', typeof layer === 'string' ? layer : layer.id, ...args); return this; }
  }
  for (const method of ['set','track','removeTrack','modifier','bake','editKeys','editItem','offsetLayerPosition']) Timeline.prototype[method] = function(...args) { call('timeline.method', this.id, method, ...args); return this; };
  class Machine {
    constructor(id) { this.id = id; }
    get data() { return call('machine.data', this.id); }
    addState(...args) { return call('machine.method', this.id, 'addState', ...args); }
    addTransition(...args) { call('machine.method', this.id, 'addTransition', ...args); return this; }
    setInitial(...args) { call('machine.method', this.id, 'setInitial', ...args); return this; }
    remove() { call('machine.method', this.id, 'remove'); }
  }
  for (const method of ['set','updateState','removeState','updateTransition','removeTransition']) Machine.prototype[method] = function(...args) { call('machine.method', this.id, method, ...args); return this; };
  class Particles {
    constructor(id) { this.id = id; }
  }
  for (const property of ['data','presets','motionModifiers']) Object.defineProperty(Particles.prototype, property, { get() { return call('particles.get', this.id, property); } });
  for (const method of ['getPreset','addMotionModifier']) Particles.prototype[method] = function(...args) { return call('particles.method', this.id, method, ...args); };
  for (const method of ['simulation','editGraph','patch','applyPreset','emission','visual','animation','random','rendering','appearance','seed','life','lifeKey','removeLifeKey','clearLife','updateMotionModifier','removeMotionModifier']) Particles.prototype[method] = function(...args) { call('particles.method', this.id, method, ...args); return this; };
  class Spline {
    constructor(id) { this.id = id; }
    get layerId() { return this.id; }
  }
  for (const property of ${JSON.stringify(SPLINE_SCRIPT_SURFACE.properties)}) Object.defineProperty(Spline.prototype, property, { get() { return call('spline.get', this.id, property); } });
  for (const method of ${JSON.stringify(SPLINE_SCRIPT_SURFACE.valueMethods)}) Spline.prototype[method] = function(...args) { return call('spline.method', this.id, method, ...args); };
  for (const method of ${JSON.stringify(SPLINE_SCRIPT_SURFACE.chainMethods)}) Spline.prototype[method] = function(...args) { call('spline.method', this.id, method, ...args); return this; };
  class Explorer {}
  for (const property of ['tree','roots','nodes']) Object.defineProperty(Explorer.prototype, property, { get() { return call('explorer.get', property); } });
  for (const method of ['node','query','children','ancestors','descendants','group','ungroup','reparent','rename','reorder','moveBefore','moveAfter','setFlags']) Explorer.prototype[method] = function(...args) { return call('explorer.method', method, ...args); };
  const explorer = Object.freeze(new Explorer());
  const scene = {
    get explorer() { return explorer; },
    add: kind => new Layer(call('scene.add', kind)),
    get: id => { const found = call('scene.get', id); return found ? new Layer(found) : null; },
    find: name => { const found = call('scene.find', name); return found ? new Layer(found) : null; },
    get layers() { return call('scene.layers').map(id => new Layer(id)); },
    remove: layer => call('scene.remove', typeof layer === 'string' ? layer : layer.id),
    clone: (layer, ...args) => call('scene.clone', layer.id, ...args).map(id => new Layer(id)),
    array: (source, ...args) => call('scene.array', Array.isArray(source) ? source : source.id, ...args).map(id => new Layer(id)),
    cloneLayers: (...args) => call('scene.cloneLayers', ...args).map(id => new Layer(id)),
    measure: query => call('scene.measure', query),
    preparePhysicsWorldBake: () => call('scene.preparePhysicsWorldBake'),
    prepareFractureGeometry: request => call('scene.prepareFractureGeometry', request),
    prepareAppliedFractureBake: request => call('scene.prepareAppliedFractureBake', request),
    inspectFractureGeometry: request => call('scene.inspectFractureGeometry', request),
    prepareDynamicMeshBake: request => call('scene.prepareDynamicMeshBake', request),
    prepareParticleBake: request => call('scene.prepareParticleBake', request),
    material: Object.freeze({
      read: request => call('scene.material.read', request),
      edit: request => call('scene.material.edit', request),
    }),
    texture: Object.freeze({
      read: request => call('scene.texture.read', request),
      edit: request => call('scene.texture.edit', request),
    }),
    uv: Object.freeze({
      read: request => call('scene.uv.read', request),
      edit: request => call('scene.uv.edit', request),
    }),
    image: Object.freeze({
      open: request => call('scene.image.open', request),
      read: request => call('scene.image.read', request),
      edit: request => call('scene.image.edit', request),
      apply: request => call('scene.image.apply', request),
      discard: request => call('scene.image.discard', request),
    }),
    model: Object.freeze({
      limits: () => call('scene.model.limits'),
      exchange: request => call('scene.model.exchange', request),
      mesh: request => call('scene.model.mesh', request),
      object: request => call('scene.model.object', request),
      animation: request => call('scene.model.animation', request),
      editAnimation: request => call('scene.model.editAnimation', request),
      rig: request => call('scene.model.rig', request),
      editRig: request => call('scene.model.editRig', request),
      ik: request => call('scene.model.ik', request),
      setIk: request => call('scene.model.setIk', request),
      face: request => call('scene.model.face', request),
      wires: request => call('scene.model.wires', request),
      editWire: request => call('scene.model.editWire', request),
      character: request => call('scene.model.character', request),
      duplicate: request => call('scene.model.duplicate', request),
      editCharacter: request => call('scene.model.editCharacter', request),
      package: request => call('scene.model.package', request),
      stack: request => call('scene.model.stack', request),
    }),
    render: Object.freeze({
      list: request => call('scene.render.list', request || {}),
      export: request => call('scene.render.export', request),
      capabilities: request => call('scene.render.capabilities', request),
      start: request => call('scene.render.start', request),
      status: request => call('scene.render.status', request),
      outputs: request => call('scene.render.outputs', request),
      preview: request => call('scene.render.preview', request),
      composition: request => call('scene.render.composition', request),
      edit: request => call('scene.render.edit', request),
      cancel: request => call('scene.render.cancel', request),
    }),
    inspectParticleSimulation: request => call('scene.inspectParticleSimulation', request),
    measureParticleGeometry: request => call('scene.measureParticleGeometry', request),
    controlParticleCapture: request => call('scene.controlParticleCapture', request),
    physicsWorld: () => call('scene.physicsWorld'),
    editPhysicsWorld: operation => call('scene.editPhysicsWorld', operation),
    editPhysicsSimulation: operation => call('scene.editPhysicsSimulation', operation),
    preparePhysicsSimulationBake: request => call('scene.preparePhysicsSimulationBake', request),
    previewExpressionBake: request => call('scene.previewExpressionBake', request),
    applyExpressionBake: id => call('scene.applyExpressionBake', id),
    editMotionBlurBake: (layerId, operation) => call('scene.editMotionBlurBake', layerId, operation),
    editViewportHelpers: operation => call('scene.editViewportHelpers', operation),
    mirror: (...args) => call('scene.mirror', ...args).map(id => new Layer(id)),
    addEmitter: (...args) => new Layer(call('scene.addEmitter', ...args)),
    addPath: (...args) => new Layer(call('scene.addPath', ...args)),
    addSpline: (...args) => { const id = call('scene.addSpline', ...args); return id ? new Layer(id) : null; },
    composition: (...args) => call('scene.composition', ...args),
    configureDepth25D: options => call('scene.configureDepth25D', options),
    get timelines() { return call('scene.timelines'); },
    createTimeline: (...args) => new Timeline(call('scene.createTimeline', ...args)),
    timeline: id => new Timeline(call('scene.timeline', id)),
    useTimeline: id => new Timeline(call('scene.useTimeline', id)),
    cloneTimeline: (...args) => new Timeline(call('scene.cloneTimeline', ...args)),
    deleteTimeline: id => call('scene.deleteTimeline', id),
    addStateMachine: (...args) => new Machine(call('scene.addStateMachine', ...args)),
    stateMachine: id => new Machine(call('scene.stateMachine', id)),
    audioClip: (...args) => new Layer(call('scene.audioClip', ...args)),
    snapshot: () => call('scene.snapshot'),
    addParam: (...args) => call('scene.addParam', ...args),
    addTrigger: (...args) => call('scene.addTrigger', ...args),
    wire: (...args) => call('scene.wire', ...args),
    log: (...args) => call('scene.log', ...args),
  };
  for (const method of ${JSON.stringify(rigBoneScriptMethods)}) scene[method] = (...args) => new Layer(call('scene.' + method, ...args));
  for (const collection of ['assets','assetCollections','parameters','triggers','bindings','parameterWires','stateMachines','initialState','particlePresets']) Object.defineProperty(scene, collection, { get() { return call('scene.' + collection); } });
  for (const method of ['editAssetCollection','setInitialState','editEntity','wireParameters','removeStateMachine','updateParam','removeParam','updateTrigger','removeTrigger','updateWire','removeWire','addBinding','updateBinding','removeBinding']) scene[method] = (...args) => call('scene.' + method, ...args);
  globalThis.scene = Object.freeze(scene);
  globalThis.console = Object.freeze({log: scene.log, warn: scene.log, error: scene.log});
})();`

export async function runSafeScript(code: string, initial: ChronoScene, timeoutMs = LIMITS.scriptMs) {
  if (typeof code !== 'string' || code.length > LIMITS.scriptBytes) throw new Error('Script size limit exceeded')
  assertScene(initial)
  const engine = await getQuickJS()
  const runtime = engine.newRuntime()
  runtime.setMemoryLimit(LIMITS.scriptMemory)
  runtime.setMaxStackSize(512 * 1024)
  const deadline = Date.now() + Math.min(Math.max(timeoutMs, 10), LIMITS.scriptMs)
  runtime.setInterruptHandler(() => Date.now() > deadline)
  const context = runtime.newContext()
  let scene = structuredClone(initial)
  let commands = 0
  let bakeRequest: ScriptBakeRequest | undefined
  let desktopRequest: DesktopRequest | undefined
  let particleRequest: ScriptParticleHostRequest | undefined
  const authoring = new AuthoringHintCollector()
  let budgetError: Error | undefined
  const logs: string[] = []
  const api = createSceneAPI({ getScene: () => scene, applyCommand: cmd => {
    if (++commands > LIMITS.commands || Date.now() > deadline) throw budgetError = new Error('Script execution budget exceeded')
    scene = cmd.execute(scene)
    authoring.add(commandAuthoringHints(cmd))
    if (scene.layers.length > LIMITS.layers || scene.timelines.length > LIMITS.timelines) throw new Error('Scene object limit exceeded')
    const keyframes = scene.timelines.reduce((n, tl) => n + tl.tracks.reduce((m, tr) => m + tr.keyframes.length, 0), 0)
    if (keyframes > LIMITS.keyframes) throw budgetError = new Error('Keyframe limit exceeded')
  } }, line => { if (logs.length < 200 && line.length < 4096) logs.push(line) })
  const layerMethods = new Set(['geometry2d', 'rig2d', 'get', 'set', 'patch', 'font', 'stroke', 'shapeParam', 'parent', 'interactive', 'followPath', 'editEffect', 'editMask', 'assignImage', 'setSplineDimension', 'configureParticles', 'key', 'audioGain', 'audioFades', 'moveAudio', 'trimAudio', 'splitAudio'])
  const layerProperties = new Set(['data', 'pos', 'opacity', 'rotation', 'scale', 'size', 'fill', 'text', 'cornerRadius', 'blendMode', 'name', 'type'])
  const sceneCollections = new Set(['assets', 'assetCollections', 'parameters', 'triggers', 'bindings', 'parameterWires', 'stateMachines', 'initialState', 'particlePresets'])
  const timelineMethods = new Set(['set', 'track', 'removeTrack', 'modifier', 'bake', 'key', 'editKeys', 'editItem', 'offsetLayerPosition'])
  const particleProperties = new Set(['data', 'presets', 'motionModifiers'])
  const particleMethods = new Set(['getPreset', 'simulation', 'editGraph', 'patch', 'applyPreset', 'emission', 'visual', 'animation', 'random', 'rendering', 'appearance', 'seed', 'life', 'lifeKey', 'removeLifeKey', 'clearLife', 'addMotionModifier', 'updateMotionModifier', 'removeMotionModifier'])
  const splineProperties = new Set(['data', 'bounds'])
  const splineMethods = new Set<string>([...SPLINE_SCRIPT_SURFACE.valueMethods, ...SPLINE_SCRIPT_SURFACE.chainMethods])
  const explorerProperties = new Set(['tree', 'roots', 'nodes'])
  const explorerMethods = new Set(['node', 'query', 'children', 'ancestors', 'descendants', 'group', 'ungroup', 'reparent', 'rename', 'reorder', 'moveBefore', 'moveAfter', 'setFlags'])

  const bridge = context.newFunction('__choronoInvoke', input => {
    try {
      const raw = context.getString(input)
      if (raw.length > LIMITS.sceneBytes || Date.now() > deadline) throw new Error('Script execution budget exceeded')
      const { op, args } = JSON.parse(raw)
      const colorValueIndex = op === 'layer.method' && args[1] === 'key' && isColorTarget(args[2]) ? 4
        : op === 'timeline.method' && args[1] === 'key' && isColorTarget(args[3]) ? 5
        : op === 'particles.method' && args[1] === 'lifeKey' && args[2] === 'color' ? 4 : undefined
      assertOperation(args, { colorValueIndex,
        colorTarget: (op === 'timeline.method' && args[1] === 'track' && isColorTarget(args[2]))
          || (op === 'particles.method' && ['life', 'lifeKey'].includes(args[1]) && args[2] === 'color'),
        byteBudgetKeys: op === 'scene.prepareParticleBake' || op === 'scene.controlParticleCapture' ? ['maxBytes'] : undefined,
        uint32ValueIndex: op === 'particles.method' && args[1] === 'seed' ? 2 : undefined })
      let value: any
      if (op === 'explorer.get' && explorerProperties.has(args[0])) value = (api.explorer as unknown as Record<string, unknown>)[args[0]]
      else if (op === 'explorer.method' && explorerMethods.has(args[0])) {
        const handle = api.explorer
        value = ((handle as unknown as Record<string, Function>)[args[0]]).apply(handle, args.slice(1))
        if (value === handle) value = null
      } else if (op === 'spline.get' || op === 'spline.method' || op === 'particles.get' || op === 'particles.method') {
        const layer = api.get(args[0])
        if (!layer) throw new Error('Layer not found')
        const spline = op.startsWith('spline.')
        const handle = spline ? layer.spline : layer.particles
        const properties = spline ? splineProperties : particleProperties
        const methods = spline ? splineMethods : particleMethods
        if (op.endsWith('.get') && properties.has(args[1])) value = (handle as unknown as Record<string, unknown>)[args[1]]
        else if (op.endsWith('.method') && methods.has(args[1])) value = ((handle as unknown as Record<string, Function>)[args[1]]).apply(handle, args.slice(2))
        else throw new Error('Unsupported domain operation')
        if (value === handle) value = null
      } else if (op === 'scene.layers') value = api.layers.map(l => l.id)
      else if (op === 'scene.timelines') value = api.timelines
      else if (op === 'scene.model.limits') value = modelCapacity
      else if (op === 'scene.snapshot') value = api.snapshot()
      else if (op.startsWith('scene.') && sceneCollections.has(op.slice(6))) value = api[op.slice(6) as 'assets']
      else if (op === 'scene.addStateMachine') {
        const machine = api.addStateMachine(...args as [string?])
        value = machine.id
      } else if (op === 'scene.cloneLayers' || op === 'scene.mirror' || op === 'scene.array') {
        const operation = op.slice(6) as 'array' | 'cloneLayers' | 'mirror'
        const source = operation === 'array' && typeof args[0] === 'string' ? api.get(args[0]) : args[0]
        if (!source || !(source instanceof LayerHandle) && (!Array.isArray(source) || source.some(id => typeof id !== 'string')))
          throw new Error('Supply an existing layer or a list of layer IDs.')
        value = (api[operation] as Function)(source, ...args.slice(1)).map((layer: LayerHandle) => layer.id)
      } else if (op === 'scene.remove' || op === 'scene.clone') {
        const handle = api.get(args[0])
        if (!handle) throw new Error('Layer not found')
        if (op === 'scene.clone') assertCloneBudget(scene, handle.id, args[1] ?? 1)
        value = (api[op.slice(6) as 'clone'] as Function)(handle, ...args.slice(1))
        if (Array.isArray(value)) value = value.map((l: LayerHandle) => l.id)
      } else if (desktopTool(op)) {
        if (desktopRequest || particleRequest || bakeRequest) throw new Error('A script can request one host operation.')
        const method = op.split('.')[2]
        if (!args[0] || typeof args[0] !== 'object' || Array.isArray(args[0]))
          throw new Error('Supply one host request object.')
        const input = { ...args[0] }
        for (const key of ['requestId','readToken','sessionId','expectedRevision'])
          if (Object.hasOwn(input, key)) throw new Error('Render authorization belongs to the outer script.')
        if (method === 'capabilities') input.checkOnly = true
        if (method === 'preview') input.previewIndex ??= 0
        desktopRequest = { name: desktopTool(op)!, input }
      } else if (op === 'scene.inspectParticleSimulation' || op === 'scene.measureParticleGeometry' || op === 'scene.controlParticleCapture') {
        if (bakeRequest || particleRequest) throw new Error('A script can request one host operation.')
        if (!args[0] || typeof args[0] !== 'object' || Array.isArray(args[0])) throw new Error('Supply particle options.')
        particleRequest = op === 'scene.inspectParticleSimulation' ? { name: 'inspect_particle_simulation', input: args[0] }
          : op === 'scene.measureParticleGeometry' ? { name: 'measure_particle_geometry', input: args[0] }
            : { name: 'control_particle_capture', input: args[0] }
      } else if (op === 'scene.prepareParticleBake') {
        if (particleRequest) throw new Error('A script can request one host operation.')
        if (bakeRequest) throw new Error('A script can request one bake.')
        if (!args[0] || typeof args[0] !== 'object' || Array.isArray(args[0])) throw new Error('Supply particle bake options.')
        bakeRequest = { name: 'prepare_particle_bake', input: args[0] }
      } else if (op === 'scene.prepareFractureGeometry' || op === 'scene.prepareAppliedFractureBake') {
        if (bakeRequest || particleRequest) throw new Error('A script can request one host operation.')
        if (!args[0] || typeof args[0] !== 'object' || Array.isArray(args[0])) throw new Error('Supply a fracture request.')
        bakeRequest = op === 'scene.prepareFractureGeometry'
          ? { name: 'prepare_fracture_geometry', input: args[0] }
          : { name: 'prepare_applied_fracture_bake', input: args[0] }
      } else if (op === 'scene.inspectFractureGeometry') value = api.inspectFractureGeometry(args[0])
      else if (op === 'scene.preparePhysicsWorldBake' || op === 'scene.prepareDynamicMeshBake' || op === 'scene.preparePhysicsSimulationBake') {
        if (bakeRequest) throw new Error('A script can request one bake.')
        bakeRequest = op === 'scene.preparePhysicsWorldBake' ? { name: 'prepare_physics_world_bake', input: {} }
          : op === 'scene.prepareDynamicMeshBake' ? { name: 'prepare_dynamic_mesh_bake', input: args[0] }
            : { name: 'prepare_physics_simulation_bake', input: args[0] }
      } else if (op === 'scene.configureDepth25D') value = api.configureDepth25D(args[0])
      else if (op.startsWith('scene.') && ['add', 'get', 'find', 'addEmitter', 'addPath', 'addSpline', ...rigBoneScriptMethods, 'composition', 'createTimeline', 'timeline', 'useTimeline', 'cloneTimeline', 'deleteTimeline', 'addParam', 'addTrigger', 'wire', 'wireParameters', 'log', 'stateMachine', 'removeStateMachine', 'audioClip', 'editAssetCollection', 'setInitialState', 'editEntity', 'updateParam', 'removeParam', 'updateTrigger', 'removeTrigger', 'updateWire', 'removeWire', 'addBinding', 'updateBinding', 'removeBinding', 'measure', 'previewExpressionBake', 'applyExpressionBake', 'editMotionBlurBake', 'editViewportHelpers', 'physicsWorld', 'editPhysicsWorld', 'editPhysicsSimulation'].includes(op.slice(6))) {
        value = (api[op.slice(6) as 'add'] as Function)(...args)
        if (value instanceof LayerHandle || value instanceof TimelineHandle || value instanceof StateMachineHandle) value = value.id
      } else if (op.startsWith('layer.')) {
        const handle = api.get(args[0])
        if (!handle) throw new Error('Layer not found')
        const name = args[1]
        if (op === 'layer.method' && layerMethods.has(name)) value = (handle[name as 'set'] as Function).apply(handle, args.slice(2))
        else if (op === 'layer.get' && layerProperties.has(name)) value = handle[name as 'pos']
        else if (op === 'layer.set' && layerProperties.has(name) && !['id', 'name', 'type', 'data'].includes(name)) (handle as any)[name] = args[2]
        else throw new Error('Unsupported layer operation')
        if (value instanceof LayerHandle) value = value.id
      } else if (op.startsWith('timeline.')) {
        const handle = api.timeline(args[0])
        if (op === 'timeline.data') value = handle.data
        else if (op === 'timeline.method' && timelineMethods.has(args[1])) {
          if (args[1] === 'bake' && handle.data.durationMs / 1000 * (args[3] ?? 60) > LIMITS.keyframes) throw new Error('Bake sample limit exceeded')
          value = (handle[args[1] as 'set'] as Function).apply(handle, args.slice(2))
        }
        else throw new Error('Unsupported timeline operation')
        if (value instanceof TimelineHandle) value = value.id
      } else if (op === 'machine.data' || (op === 'machine.method' && ['set', 'remove', 'addState', 'updateState', 'removeState', 'addTransition', 'updateTransition', 'removeTransition', 'setInitial'].includes(args[1]))) {
        const handle = api.stateMachine(args[0])
        value = op === 'machine.data' ? handle.data : (handle[args[1] as 'addState'] as Function).apply(handle, args.slice(2))
        if (value instanceof StateMachineHandle) value = value.id
      } else throw new Error('Unsupported script operation')
      return context.newString(JSON.stringify({ value: value ?? null }))
    } catch (error) {
      return context.newString(JSON.stringify({ error: (error as Error).message }))
    }
  })
  context.setProp(context.global, '__choronoInvoke', bridge)
  bridge.dispose()
  try {
    context.unwrapResult(context.evalCode(facade)).dispose()
    const result = context.evalCode(`(function(scene) { "use strict";\n${code}\n})(scene)`, 'chorono-script.js', { type: 'global' })
    if (result.error) {
      const error = context.dump(result.error)
      result.error.dispose()
      throw new Error(error.message ?? String(error))
    }
    const returned = context.dump(result.value)
    result.value.dispose()
    if (returned && typeof returned === 'object' && 'then' in returned) throw new Error('Scripts must be synchronous')
    if (budgetError) throw budgetError
    if (desktopRequest && (commands || bakeRequest || particleRequest)) throw new Error('Run one host request in a separate script.')
    if (bakeRequest && commands) throw new Error('Run the bake preparation in a separate script after publishing source edits.')
    if (particleRequest && (commands || bakeRequest)) throw new Error('Run one particle host operation in a separate script after publishing source edits.')
    assertScene(scene)
    return { scene, logs, commandCount: commands, authoringHints: authoring.hints, bakeRequest, particleRequest, desktopRequest }
  } finally {
    context.dispose()
    runtime.dispose()
  }
}
