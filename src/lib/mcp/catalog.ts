import { defaultArraySettings } from '../model3d/modeling/stack/ArrayModifier'
import { defaultBevelSettings } from '../model3d/modeling/stack/BevelModifier'
import { defaultShellSettings } from '../model3d/modeling/stack/ShellModifier'
import { defaultSubdivisionSettings } from '../model3d/modeling/stack/SubdivisionModifier'
import { defaultMirrorSettings } from '../model3d/modeling/stack/MirrorModifier'
import { defaultXFormSettings } from '../model3d/modeling/stack/XFormModifier'
import { rigScriptKinds } from '../script/api/rig2d'
import { geometryScriptOperations } from '../script/api/geometry2d'
import { geometryModifierRegistry } from '../modifiers'
import { SCRIPT_AUTHORING_CAPABILITIES } from '../script/validation/Script2DScope'
import { SPLINE_EDITING_CAPABILITIES } from './spline/capabilities'
import Ajv from 'ajv'
import { actionRegistry } from '../ai/ActionRegistry'
import { bootstrapMCPActions } from './actions'
import { EXTRA_TOOLS } from './extraTools'
import { withBridgeParameters, withNativeToolContract } from './toolContext'
import { layerRegistry } from '../registry'
import { getAllParticlePresets } from '../particles/presets'
import { assertOperation, LIMITS, MCP_VERSION, type ToolDefinition, type JsonObject } from './protocol'
import { ToolCatalogIndex } from './tools/ToolCatalogIndex'
import { implementationToolName, type ToolCatalogProfile } from './tools/ToolCatalogPolicy'
import { assertSourceFields, isSourceMutation, SOURCE_EDITING_CAPABILITIES } from './source/ToolSourcePolicy'
import { nativeToolArguments } from './source/NativeArguments'

const scriptAuthoring = { ...SCRIPT_AUTHORING_CAPABILITIES, rig2d: rigScriptKinds, geometry2d: geometryScriptOperations }

export const SCRIPT_HELP = `Chorono SceneAPI ${MCP_VERSION}. The outer run_script call requires expectedRevision/readToken from get_scene. A dry run returns a NEW plan-bound readToken and revision for apply_script_plan; never rerun code to commit a plan. These authorization fields are not SceneAPI methods or scene data.
Scripts are synchronous authoring operations; they create editable layers/tracks rather than running every playback frame.
scene.add(kind) -> Layer; scene.get(id), scene.find(name), scene.layers; scene.remove(handle)
scene.snapshot() returns the complete current scene as detached JSON, including optional authoring v1 metadata. Creation and field writers differ; missing attribution is unknown. The ledger is editor-managed, not an animation parameter or actor setter API. scene.assets/assetCollections/parameters/triggers/bindings/parameterWires/stateMachines/initialState are detached JSON getters. Editing these copies never changes the editor; use command methods. scene.setInitialState(object) replaces initialState.
Layer: id/name/type getters; pos=[x,y], size=[w,h], opacity, rotation, scale=[x,y], fill, text, cornerRadius, blendMode
layer.rig2d(action,{timeMs?,timelineId?,autoKey?}) samples the script timeline (scene.useTimeline or first, default 0 local ms). Writes return null; diagnostics returns this chain. Actions: link(driverId), ik(lowerId,targetId), unlink, unlinkKeepPose, clearIK, setJointLimit(joint,limit?), flip, preferPose, clearPreference, setWeight(weight 0..1), matchFK, matchIK, diagnostics. Use objects, e.g. {kind:'matchFK'}. Set keys via layer.key('twoBoneIK2d.weight',ms,value). Native set_ik2d_weight/match_ik2d_pose sample the paused editor.
layer.geometry2d(toolName, options?) uses the native geometry schema with the receiving layer supplying layerId/sourceLayerId. Returns the affected layer ID or the new independent mesh ID. Supported names: ${geometryScriptOperations.join(', ')}. Discover individual schemas via get_capabilities({toolName}); edit_2d_modifier_stack also returns modifierDescriptors. Registered modifier settings are static; physics jobs and Boolean preview remain host workflows.
Layer reads: layer.data is a detached complete Layer; layer.get('style.fill.color') reads a detached nested value (null if missing). Layer methods: set(Partial<Layer>) shallowly replaces nested objects; patch(deepPartial) recursively merges objects and replaces arrays/scalars/null, preserving unrelated nested settings. patch refuses id/type changes. font({family,size,weight,color,align}), stroke({color,width,opacity}), shapeParam(name,value), parent(handle|id|null), interactive(options), followPath(pathId,options), configureParticles(config), key(property,timeMs,value,easing)
Composition scripting uses the shared native validation command. Optional scene.composition(patch,{timelineId}) synchronizes duration only with that explicit Timeline; omission preserves legacy metadata-only behavior. FPS never retimes millisecond keys.
Boxed 3D: import GLB/self-contained glTF bytes through native import_asset, then edit static pose/camera/lighting and optional 2D box with native update_model3d. The 2D script surface can edit the outer layer transform; the internal model3d payload is protected. Internal model3d.* channels are excluded from main 2D Timeline key authoring; Native Edit content offers private numeric placement/camera clips with its own Timeline and polygon primitives (Box, Sphere, Cylinder, Cone, Plane) and view-local Edit Mode subobject selection. The separate Spline Extrusion mode is a placeholder. Native extrude_model3d_face authors one convex face on an existing native modeling object. MCP/scripts cannot create 3D primitives or private clips. Imported GLB rig/clip editing remains unsupported.
scene.composition({width,height,durationMs,frameRate,backgroundColor}); scene.createTimeline({id,durationMs,loop,autoplay}); scene.timelines
scene.useTimeline(id) selects the timeline used by subsequent Layer.key calls. scene.timeline(id) returns Timeline; scene.cloneTimeline(id,newId); scene.deleteTimeline(id)
cloneTimeline keeps the same objects and animation values but assigns fresh keyframe ids. Read the clone before targeting individual keys. Reassign state-machine references before deleting a timeline.
Audio clips: import_asset imports and places a file, or add_audio_clip reuses an existing asset. Native move_audio_clip/trim_audio_clip/split_audio_clip/set_audio_gain/set_audio_fades share editor undo behavior. audio.volume is linear gain (0..4), UI gain is in dB; 0dB=1, -6.0206dB=0.5. audio.fadeInMs/fadeOutMs/pan/timelineId are editable. Never use generic animation stretching to trim audio. Render audio with render_audio_preview/export_audio; PNG preview has no sound.
In scripts, scene.audioClip(assetId,{timelineId?,startMs?,layerId?,name?}) returns a Layer and uses native placement/membership/duration commands. layer.audioGain(gainDb,{timeMs?,timelineId?}), audioFades({fadeInMs?,fadeOutMs?}), moveAudio(startMs,{timelineId?}), trimAudio({startMs?,endMs?},{timelineId?}), splitAudio(timeMs,{timelineId?,rightLayerId?})->rightLayer share native safe audio commands. Animated gain requires timeMs; an existing gain key keeps its id/easing/metadata. Use these helpers instead of raw audio/timing patches for clip edits.
Timeline: id, data; set(options), key(layerOrId,property,timeMs,value,easing), track(target,patch), removeTrack(target), modifier(target,{type,parameters,weight,blendMode}), bake(target,fps,tolerance,{startMs?,endMs?})
Numeric layer Timeline.track configuration also ensures explicit timeline membership; Curve Editor can display zero-key numeric controllers without baking. Bake defaults to the full local timeline; an optional local-ms window preserves outside keys, while stripping signal fields globally. Maximum 240 FPS / 20000 samples; tolerance bounds normalized vertical simplification error at samples, not continuous equality.
Source keys: Layer.key, Timeline.key and upsert_keyframes preserve existing ID/tangents/segment settings and omitted easing at the same local time (1e-6 ms tolerance); explicit easing replaces it. New keys default linear. Nearby fractional keys stay separate; ambiguous coincident keys refuse. These operations do not bake driven controllers/bindings.
Animation values: numbers interpolate with easing; color property paths interpolate RGB/alpha channels (CSS hex/rgb/hsl, RGBA ColorValue 0..255, legacy packed RGB); Vec2 values interpolate x/y. Ordinary strings and booleans hold until the next key. Controllers, signal modifiers and bake are numeric-only. Values must match the property's model/schema. Renderer applies evaluated values to layer data before drawing, including particles, repeaters, geometry, typography, effects and masks. Key existing point/handle scalar coordinates for fixed-topology path/spline motion; whole-object topology morphing is not supported.
Easing: linear, hold, easeIn, easeOut, easeInOut or {type:'customBezier',bezier:{cx1:0.2,cy1:0,cx2:0.3,cy2:1}}. Easing is applied from the START keyframe.
scene.clone(handle,count,{offsetX,offsetY,mode,timelineId?}); scene.array(handle,{pattern:'radial',count:8,radius:120},{timelineId?}). Both copy the active useTimeline animation, or first timeline by default; explicit timelineId overrides it.
scene.addPath([[x,y],...],{role:'motion'|'visual',closed,x,y,name}); scene.addSpline(kind,params,options); layer.followPath(path.id,{orientToPath:true}); animate followPath.progress 0..1
scene.addEmitter(preset,options); scene.addParam(id,value,{type,min,max}); scene.wire(sourceProperty,targetProperty,expression,options); scene.addTrigger(eventType,actionType,options)
Particle domain: scene.particlePresets and layer.particles.presets return detached metadata; particles.data is detached full config. getPreset(name), applyPreset(name), patch(deepPartial), emission(patch), visual(patch), animation(patch), random(patch), rendering(patch), seed(uint32OrString). Presets preserve the layer shell; configureParticles also uses validated deep merging. life(channel,stops), lifeKey(channel,t,value,easing?), removeLifeKey(channel,t), clearLife(channel), with channel scale/opacity/color and normalized t=0..1. Life easing belongs to the DESTINATION stop; color accepts CSS or RGBA0..255. motionModifiers getter; addMotionModifier('noiseDrift'|'sineWave'|'spiral',options)->index, updateMotionModifier(index,patch), removeMotionModifier(index). Indices shift on removal. Path/source-layer emission references existing area.pathLayerId/sourceLayerId geometry; circle/rectangle emitFromEdge and modifier phase are native settings. Flow graphs and additional burstMarkers are not implemented and are rejected.
Spline domain: layer.spline.data/bounds; getPoint/getHandle/getSegment/getContour/getSubShape(id) return detached records or null. appendPrimitive(kind,params,{x?,y?,name?}) and addContour(anchors,{closed?,subShapeId?,name?}) return {subShapeIds,contourIds,pointIds,handleIds,segmentIds}. Primitive kinds: line,rectangle,circle,ellipse,arc,donut,ngon,star. addPoint(contourId,{x,y,type?},{afterPointId?})->pointId; movePoint(id,x,y), removePoint(id), setPointType(id,'corner'|'smooth'|'bezier'|'bezierCorner'), setPointLocked(id,bool). setHandle(pointId,'in'|'out',{x,y,locked?})->handleId; removeHandle(pointId,kind), setHandleLocked(handleId,bool). setSegmentType(id,'line'|'cubic'), setQuadraticControl(id,{x,y}), splitSegment(id,t)->{pointId,segmentIds}, 0<t<1. setContourClosed(id,bool), reverseContour(id), removeContour(id), removeSubShape(id), setSubShape(id,{name?}), setFillRule('nonzero'|'evenodd'), transform({a,b,c,d,e,f},{subShapeId?}). offsetContour/outlineContour(contourId,distance,'outward'|'inward'|'left'|'right')->new sibling layer ID; chamferCorners(contourId,pointIds,distance), filletCorners(contourId,pointIds,radius) replace one contour through guarded commands. Coordinates are layer-local; transform/pivot/parent stay unchanged. Unsafe changes to keyed/driven geometry or removal of referenced IDs refuse atomically; no animation tracks are implicitly deleted. Locked/frozen hierarchy and point/handle locks are respected. Instance particle/spline data is readable; edit the source explicitly.
Native spline editing: prepare_spline_edit takes one explicit operation with Point/Edge/Object IDs, prepares a guarded private draft and actual PNG, and returns planId/revision plus a NEW plan-bound readToken. apply_spline_edit commits those exact IDs as one Undo; discard_spline_edit releases the plan/token without source changes. Offset/Chamfer/Fillet/Boolean use native bounded workers, not synchronous script methods. layer.spline.edit(operation) supports topology, append, draw (NEW local anchors plus optional startPointId/endPointId/autoClose), transform, movePoint, pointType, edgeType, paint, attach and detach. Result IDs are returned; UI selection, snap and drawing preferences are unchanged. Boolean retains protected sources; re-edit using ownerId. Plans share a 50-count/64MiB estimated source budget and expire after five minutes.
Explorer domain: scene.explorer.tree/nodes metadata, roots id list; node(id,{timelineId?,timeMs?}) also includes full layer data, relationships, flags, links, track summaries, effects and worldBounds (null for hidden geometry/audio). children(id|null), ancestors(id), descendants(id) return ids. query(search,options?) or query({search,timelineId,timeMs,parentId,recursive,includeAncestors,offset,limit}) uses the panel faceted grammar; default returns matches in authored order, includeAncestors retains their chain. Read defaults to script-selected/first timeline at t=0. group(ids,{name?})->groupId, ungroup(id,{keepWorld?})->childIds, reparent(ids,parentId|null,{keepWorld?,timeMs?})->movedIds, rename(id,name), reorder(id,siblingIndex), moveBefore/After(id,referenceId), setFlags(ids,{hidden?,locked?,solo?,pinned?}). World placement is preserved by default; group siblings before transform animation. Lossy shear/singular/animated/bound transforms or group compositing require bake or explicit keepWorld:false. This is scene data access, not DOM/selection/collapse/column or temporary UI-filter control.
scene.addStateMachine(name) -> Machine; Machine.addState(name,timelineId,options) -> stateId; addTransition(from,to,event,{guard,blendMs,priority}); setInitial(stateId)
scene.stateMachine(id) opens an existing machine. Machine.data returns detached JSON; set(patch), remove(), updateState(id,patch), removeState(id), updateTransition(id,patch), removeTransition(id) edit it. State options support id/speed/entryActions/exitActions/x/y. Removing a state removes its transitions and chooses a remaining initial state.
scene.editEntity(collection,'add'|'update'|'remove',id,value?) supports parameters/triggers/bindings/parameterWires/stateMachines. Records update shallowly with immutable ids. Convenience methods: updateParam/removeParam, updateTrigger/removeTrigger, updateWire/removeWire, addBinding(fullBinding)/updateBinding/removeBinding, removeStateMachine. addTrigger and wire return their new ids.
scene.log(...values). Use get_capabilities for real object kinds and presets. No scene.update, scene.on or async I/O. Layer.set replaces nested objects, so preserve nested fields when patching existing objects.
Example:
const intro=scene.createTimeline({id:'intro',durationMs:2000});
const ball=scene.add('circle'); ball.set({name:'Hero'}); ball.pos=[80,120];
intro.key(ball,'transform.x',0,80,'easeOut').key(ball,'transform.x',1500,600);
const loop=scene.cloneTimeline('intro','loop'); loop.set({loop:true});
loop.modifier('layers.'+ball.id+'.transform.y',{type:'sine',parameters:{amplitude:30,frequency:1}});
`

let catalogPromise: Promise<ToolCatalogIndex> | undefined
/** Compose the authoritative metadata index once; concrete commands still
 * belong to ActionRegistry. Both advertised and historical calls use it. */
function getCatalogIndex(): Promise<ToolCatalogIndex> {
  return catalogPromise ??= bootstrapMCPActions().then(() => {
    const special = new Set(EXTRA_TOOLS.map(t => t.name))
    const native = actionRegistry.toMCPTools()
      .filter(tool => !special.has(tool.name))
      .map(tool => withNativeToolContract(tool, !!actionRegistry.get(tool.name)?.read))
    return new ToolCatalogIndex([...native, ...EXTRA_TOOLS].map(withBridgeParameters))
  })
}

/** Standard discovery is focused; legacy lists every pre-1.1 name. Call
 * validation is deliberately independent from this presentation choice. */
export async function getToolCatalog(profile: ToolCatalogProfile = 'standard'): Promise<ToolDefinition[]> {
  return (await getCatalogIndex()).list(profile)
}

/** Resolve a callable schema, including non-advertised historical names. */
export async function getCallableTool(name: string): Promise<ToolDefinition> {
  return (await getCatalogIndex()).get(name)
}

const ajv = new Ajv({ strict: false, allErrors: true })
const validators = new Map<string, ReturnType<typeof ajv.compile>>()
/** Validate the exact public tool name, source envelope and native workload.
 * This does not grant access or contact an editor. `withinBatch` is exclusively
 * for internal sub-action validation after outer authorization; transport
 * callers must use the default. Revisions are safe integer counters, not scene
 * coordinates. Borrowed inputs are not mutated. Throws on unknown/invalid data;
 * returns immutable metadata. Validator caches separate direct/batch schemas.
 */
export async function validateToolCall(name: string, args: JsonObject, options: { withinBatch?: boolean } = {}): Promise<ToolDefinition> {
  const tool = await getCallableTool(name)
  if (!options.withinBatch) assertSourceFields(name, args)
  const cacheKey = `${name}:${options.withinBatch ? 'batch' : 'direct'}`
  let validate = validators.get(cacheKey)
  if (!validate) {
    const schema = options.withinBatch ? { ...tool.inputSchema, required: (tool.inputSchema.required ?? []).filter((field: string) => !['expectedRevision', 'readToken'].includes(field)) } : tool.inputSchema
    validate = ajv.compile(schema); validators.set(cacheKey, validate)
  }
  if (!validate(args)) throw new Error(`Invalid arguments: ${ajv.errorsText(validate.errors)}`)
  // Source revisions are counters, not geometry/time coordinates. Their own
  // schema/safe-integer guard applies; domain workload limits see native data.
  assertOperation(nativeToolArguments(args))
  return tool
}

/** Metadata-only discovery. The no-option response preserves its historical
 * tools inventory and scripting fields; summary and single-tool modes are
 * opt-in, bounded alternatives. They never contact a live editor or mutate it. */
export async function getCapabilities(profile: ToolCatalogProfile = 'standard', options: { summary?: boolean; toolName?: string } = {}) {
  const catalog = await getCatalogIndex()
  if (options.toolName !== undefined) {
    if (options.summary) throw new Error('Use either summary:true or toolName, not both')
    const implementation = implementationToolName(options.toolName)
    const callableInBatch = implementation !== 'run_script' && !!actionRegistry.get(implementation)?.toCommand
    const result = catalog.describe(options.toolName, profile, callableInBatch)
    return { version: MCP_VERSION, sourceEditing: SOURCE_EDITING_CAPABILITIES, scriptAuthoring, splineEditing: SPLINE_EDITING_CAPABILITIES, ...result,
      ...(implementation === 'edit_2d_modifier_stack' && { modifierDescriptors: geometryModifierRegistry.list() }),
      ...(implementation === 'edit_model3d_modifier_stack' && { model3dModifierStack: { sourceField: 'model3d.modeling.objects[].modifierStack', types: ['editPoly', 'select', 'xform', 'mirror', 'subdivision', 'shell', 'bevel', 'array'], order: 'source-to-output', xformDefaults: structuredClone(defaultXFormSettings), units: 'local metres, XYZ degrees, signed scale', mask: 'explicit vertex IDs, weights 0/1', partialNegativeScale: false, mirror: { axis: 'x', space: 'object-local', defaults: { ...defaultMirrorSettings }, keepOriginal: true, weld: false, bisect: false }, subdivision: { algorithm: 'Catmull-Clark', defaults: structuredClone(defaultSubdivisionSettings), maxLevels: 4, sharedViewportRenderLevel: true, uvInterpolation: 'face-varying linear all', creaseDecay: 'uniform minus one; 10 infinite', nonManifold: 'reject' }, array: { defaults: { ...defaultArraySettings }, patterns: ['linear', 'radial'], sourceIncluded: true, stableOccurrenceIds: true, merge: false, realization: 'bounded PolyStage mesh' }, bevel: { defaults: { ...defaultBevelSettings }, profile: 'closed convex planar polyhedron, all sharp edges', width: 'rolling-ball radius in object-local metres', maxSegments: 8, overlap: 'reject' }, shell: { defaults: { ...defaultShellSettings }, units: 'object-local metres', surfaces: 'outward plus reversed inward', rim: 'open boundaries only', maxCollisionPairs: 2000000 } } }),
      ...(callableInBatch ? { batchInputSchema: { ...result.tool.inputSchema, required: (result.tool.inputSchema.required ?? []).filter((field: string) => !['expectedRevision', 'readToken'].includes(field)) } } : {}) }
  }
  const base = { version: MCP_VERSION, catalog: catalog.metadata(profile), sourceEditing: SOURCE_EDITING_CAPABILITIES, scriptAuthoring, splineEditing: SPLINE_EDITING_CAPABILITIES,
    boxed3D: { version: 5, sourceVersions: [1, 2, 3, 4, 5], kind: 'model3d', sourceField: 'Layer.model3d', importTool: 'import_asset', editTool: 'update_model3d', renderTool: 'start_model3d_render', renderStatusTool: 'get_model3d_render_job', import: ['GLB 2', 'self-contained glTF 2'], sourceLimitBytes: 16 * 1024 ** 2, presentationUnits: '1 world unit = 1 m; cm/in/design px display conversion; imported sphere radius normalized to 1 until revision-bound instance calibration', measurement: { units: ['m', 'cm', 'in', 'px'], defaultUnit: 'cm', defaultPixelsPerInch: 96, defaultGridBaseMeters: 0.1, worldAxes: { width: 'x', length: 'z', height: 'y' }, physicalImportRequiresCalibration: true }, camera: ['orbit', 'pan', 'dolly', 'roll', 'numeric yaw/pitch/roll/distance/target/FOV'], modeling: { sourceVersion: 2, editableMesh: { sourceVersion: 1, conversion: 'native detail editor', profile: 'manifold single-loop planar polygons and simple nonplanar quads', selection: ['vertex', 'edge', 'polygon'], xray: true }, authoredPrimitiveKinds: ['box', 'sphere', 'cylinder', 'cone', 'plane'], maxPrimitiveObjects: 16, editorModes: ['Polygon / Primitive', 'Edit Mesh with Extrude/Inset/Target Weld/Dissolve', 'Spline Extrusion placeholder'], modifierStack: { version: 1, types: ['editPoly', 'select', 'xform', 'mirror', 'subdivision', 'shell', 'bevel', 'array'], order: 'source-to-output', maxModifiers: 32, mask: 'hard vertex IDs', operations: ['add', 'update', 'select', 'toggle', 'move', 'remove', 'applyThrough', 'collapse'], xformUnits: 'local metres / XYZ degrees / signed scale', mirror: { axis: 'x', offsetUnit: 'metres', defaultOffset: defaultMirrorSettings.offset, keepOriginal: true, weld: false, bisect: false }, subdivision: { algorithm: 'Catmull-Clark', defaults: structuredClone(defaultSubdivisionSettings), maxLevels: 4, sharedViewportRenderLevel: true, uvInterpolation: 'face-varying linear all', creaseDecay: 'uniform minus one; 10 infinite', nonManifold: 'reject' }, array: { defaults: { ...defaultArraySettings }, patterns: ['linear', 'radial'], sourceIncluded: true, stableOccurrenceIds: true, merge: false, realization: 'bounded PolyStage mesh' }, bevel: { defaults: { ...defaultBevelSettings }, profile: 'closed convex planar polyhedron, all sharp edges', width: 'rolling-ball radius in object-local metres', maxSegments: 8, overlap: 'reject' }, shell: { defaults: { ...defaultShellSettings }, units: 'object-local metres', surfaces: 'outward plus reversed inward', rim: 'open boundaries only', maxCollisionPairs: 2000000 } }, editPoly: { operations: ['extrude-face', 'inset-face', 'target-weld', 'dissolve-edge'], retainedBase: true, maxOperations: 32 }, objectArray: { tool: 'array_model3d_objects', patterns: ['linear', 'radial'], spaces: ['world', 'local'], sourceIncluded: true, copies: 'independent native objects', maxObjects: 16, preview: 'runtime wire bounds; no object IDs', radialTransformKeys: 'explicit bake required' }, nativeObjectSnap: { entry: 'Object Mode viewport Snap', targets: ['grid', 'origin', 'visible vertex', 'visible logical edge midpoint'], radiusCssPx: 10, constraint: 'one scene-local axis', maxTargets: 4096, maxVisibilityTests: 2000000, preferences: 'viewport-only', importedNodes: false }, objectCopy: { tool: 'duplicate_model3d_objects', profile: 'independent native objects', offsetUnits: 'scene-local metres', preserves: ['mesh', 'modifier recipe', 'UV', 'material bindings', 'texture sets', 'authored private keys'], sharedAssets: true, maxObjects: 16 }, mcpStructuralAuthoring: ['extrude_model3d_face', 'edit_model3d_poly', 'edit_model3d_modifier_stack', 'duplicate_model3d_objects', 'array_model3d_objects'] }, timeline: { scope: 'outer-2d', excludedLayerPaths: ['model3d'], internalPlacement: 'static-properties or private authored content clips', isolatedContentEditor: 'native Edit content: revision-bound node tree/XYZ, polygon primitive add/remove/properties, inspection/output cameras, PBR overrides, native clip playback, private Set Key/Keys/Curve, up to 8 imported models with shared depth, exposed Wire/expression inputs, turntable/explode, atomic Apply/Cancel; MCP single-face Extrude and static modifier stack; other structural/clip authoring remains native', legacyInternalTracks: 'preserved but hidden/read-only in 2D authoring' }, output: ['portable source', 'prepared raster frame/sequence', 'Chorono Render single 3D frame'], unsupported: ['spline extrusion geometry', 'multi-face and other Edit Poly tools', 'external companion files', 'compressed codecs', 'external texture/HDRI editing', 'rig editing', '3D physics', 'basic/native runtime', 'standalone HTML'], maxRenderSide: 2048 },
    propertyExpressions: { sourceField: 'Layer.propertyExpressions', version: 1, resultTypes: ['number', 'boolean', 'string', 'color', 'vec2'], booleanTargets: ['text.uppercase', 'text.underline', 'path.closed'], booleanTargetsAreExamples: true, targetCapability: 'Schema-backed visual properties and stable spline coordinates; exact family/options/bounds apply. Lifecycle/configuration controls do not launch live jobs.', numericBakeOnly: false, timeVariables: ['timeMs', 'timeSec', 'timeNormalized'], constants: ['pi', 'e'],
      limits: { perScene: 512, perLayer: 128, namedSources: 16, formulaChars: 4096, cachedPrograms: 512 },
      authoring: 'layer.set/patch or replace_layer_fields; preserve unrelated field records and authored fallback',
      playback: 'editor, full-scene Web SDK, static SVG and raster; basic runtime/animated SVG require explicit native-key bake',
      bake: 'Properties fx → Bake to keyframes: numbers/vectors/colors use linear keys; booleans/strings use hold keys. Project-time sampling captures parameters; global-time bake rejects SM-owned clocks. Error units are source units or RGBA 0..255; discrete mismatch is 0/1.',
      functions: ['vec2', 'x', 'y', 'rgb', 'rgba', 'color', 'red', 'green', 'blue', 'alpha', 'concat', 'str', 'fixed'],
      configuration: 'Lifecycle/asset operations are not live jobs. Inspector configuration calculators apply only an explicitly reviewed result; they do not persist a formula.' },
    particlePresets: getAllParticlePresets().map(p => ({ id: p.id, name: p.name })), limits: LIMITS,
    exports: ['portable project JSON', 'runtime JSON', 'PNG preview', 'SVG', 'image sequence ZIP', 'Chorono Render PNG/MP4 transfer with built-in fallback', 'stereo WAV audio preview and mixdown'] }
  if (options.summary) return { ...base, objectKinds: layerRegistry.getAll().map(d => ({ kind: d.kind, label: d.label, category: d.category })) }
  return { ...base, tools: catalog.list('legacy'),
    objectKinds: layerRegistry.getAll().map(d => ({ kind: d.kind, label: d.label, category: d.category, properties: d.getPropertyGroups(d.createDefault()) })), scripting: SCRIPT_HELP }
}
