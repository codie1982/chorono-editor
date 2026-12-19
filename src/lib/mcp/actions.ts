import { describeWireChannels } from '../wiring/WireAdmission'
import { makeScriptEntityEditCmd, type ScriptEntityCollection, type ScriptEntityOperation } from '../script/api/entityCommands'
import { describeParticleSchema } from './particles/describeParticleSchema'
import { PARTICLE_NODE_KINDS, particleNodeDefinition } from '@/lib/particles/graph'
import { particleParameterSchema, defaultParticleParameters } from '@/lib/particles/simulation/ParticleParameterSchema'
import { particleGraphEditSchema } from '@/lib/particles/simulation/ParticleGraphEditSchema'
import { MAX_PARTICLE_DISPLAY_LIMIT } from '@/lib/particles/types/ParticleRenderingTypes'
import { registerModel3DMeshTransferActions } from '../editor/geometryAuthoring/Model3DMeshTransferActions'
import { registerModel3DPolyEditActions } from '../editor/geometryAuthoring/Model3DPolyEditActions'
import { registerModel3DExtrudeActions } from '../editor/geometryAuthoring/Model3DExtrudeActions'
import { registerModel3DStackActions } from '../editor/geometryAuthoring/Model3DStackActions'
import { registerModel3DObjectArrayActions } from '../editor/geometryAuthoring/Model3DObjectArrayActions'
import { registerModel3DObjectCopyActions } from '../editor/geometryAuthoring/Model3DObjectCopyActions'
import { registerModelAnimationActions } from '../editor/detail/ModelAnimationActions'
import { registerModel3DUvActions } from '../editor/geometryAuthoring/Model3DUvActions'
import { registerModel3DObjectActions } from '../editor/geometryAuthoring/Model3DObjectActions'
import { registerModelRigControlActions } from '../editor/detail/ModelRigControlActions'
import { actionRegistry, bootstrapAIActions } from '../ai/ActionRegistry'
import type { ActionDef } from '../ai/ActionRegistry'
import type { ChronoScene, Layer } from '../types'
import { createSceneAPI } from '../script/api/SceneAPI'
import type { SceneAPI } from '../script/api/SceneAPI'
import { makeBatchCmd } from '../editor/commands-batch'
import type { EditorCommand } from '../editor/commands-keyframe'
import { makeGroupCmd, makeUngroupCmd } from '../editor/commands-group'
import { layerRegistry } from '../registry'
import { makeAddAudioClipCmd, makePatchAudioClipCmd, makeMoveAudioClipCmd, makeTrimAudioClipCmd, makeSplitAudioClipCmd, makeSetAudioGainKeyCmd } from '../editor/commands-audio'
import { dbToGain } from '../audio/audioClip'
import { keyframeInputSchema } from '../animation/typedValueSchema'
import { timelineItemCommand, timelineItemSchema } from '../timeline/authoring/timelineItem'
import { prepareTimelineKeyEdit, timelineKeyEditSchema } from '../timeline/authoring/editTimelineKeys'
import { prepareLayerPositionOffset } from '../editor/viewportTransformEdits'
import { layerPatchSchema, particlePatchSchema } from './schema/registryPayloadSchemas'
import { modifierSchema } from './schema/modifierSchema'
import { trackPatchSchema } from './schema/trackPatchSchema'
import { assertChangedGradientPaint } from '../script/validation/ScriptPaintValues'
import { registerPhysicsWorldActions } from '../editor/physics/PhysicsWorldActions'
import { registerSimulationFamilyActions } from '../editor/physics/SimulationFamilyActions'
import { registerMeasurementActions } from '../editor/guides/registerMeasurements'
import { registerLayerAppearanceActions } from '../editor/appearance/registerAppearance'
import { registerMesh2DModelingActions } from '../editor/geometryAuthoring/Mesh2DModelingActions'
import { registerDynamicMeshActions } from '../editor/geometryAuthoring/DynamicMeshActions'
import { registerMesh2DAppearanceActions } from '../editor/geometryAuthoring/Mesh2DAppearanceActions'
import { registerMeshSkinActions } from '../editor/geometryAuthoring/MeshSkinActions'
import { registerRigBoneActions } from './rig2d/boneActions'
import { registerDepth25DActions } from '../editor/depth25d/Depth25DActions'
import { model3dPatchSchema, model3dBoxSchema } from './schema/model3dPatchSchema'
import { patchModelPresentation } from '../model3d/source/modelPatch'

let ready: Promise<void> | undefined
const str = { type: 'string', description: 'String value in the native model; use returned stable ids for references.' }
const obj = { type: 'object' }
const num = { type: 'number' }
const layerId = { type: 'string', description: 'Existing layer id from get_scene or a creation result; display names are not ids.' }
const timelineId = { type: 'string', description: 'Existing timeline id from get_scene or list_timelines; independent of the UI-selected timeline.' }
const target = { type: 'string', description: 'Full track target, for example layers.hero.transform.x. Use the same target as the existing track; positions are pixels, rotations degrees, opacity 0..1.' }

/** Collect native SceneAPI commands against a working scene and return one atomic undo command; errors leave the host scene untouched. */
function scripted(label: string, scene: ChronoScene, run: (api: SceneAPI) => void): EditorCommand {
  let working = scene
  const commands: EditorCommand[] = []
  const api = createSceneAPI({ getScene: () => working, applyCommand: cmd => { commands.push(cmd); working = cmd.execute(working) } }, () => {}, { nativeCommandAdapter: true })
  run(api)
  return makeBatchCmd(label, commands)
}

/** Register MCP-only native command adapters once after the shared AI actions.
 * Public payload hints reuse registry/animation metadata; command execution,
 * particle validation and undo ownership remain in the existing domain APIs.
 * This bootstrap allocates schema data, never a scene or browser resource. */
export function bootstrapMCPActions(): Promise<void> {
  return ready ??= bootstrapAIActions().then(() => {
    const audioAction = (name: string, description: string, properties: Record<string, any>, required: string[], toCommand: (p: any, scene: ChronoScene) => EditorCommand) => {
      actionRegistry.register({ id: `mcp.${name}`, toolName: name, description,
        parameters: { type: 'object', properties, required }, toCommand })
    }
    const time = { type: 'number', minimum: 0, description: 'Nonnegative timeline time or fade duration in milliseconds, as named by this field.' }
    audioAction('set_audio_master', 'Set saved master mix gain in dB (-60..12) and/or mute without losing its gain setting.',
      { gainDb: { type: 'number', minimum: -60, maximum: 12, description: 'Gain in decibels, -60..12; 0 dB is unity gain.' }, muted: { type: 'boolean', description: 'Mute without changing gain; omit to retain the current mute state.' } }, [], (p, scene) => {
        if (p.gainDb === undefined && p.muted === undefined) throw new Error('Supply gainDb or muted')
        return { label: 'Set Audio Master', execute: s => ({ ...s, composition: { ...s.composition,
          ...(p.gainDb === undefined ? {} : { audioVolume: dbToGain(p.gainDb) }), ...(p.muted === undefined ? {} : { audioMuted: p.muted }) } }), undo: () => scene }
      })
    audioAction('add_audio_clip', 'Add an editable audio clip from an existing audio asset to an explicit timeline. Placement, membership and duration are one undo step.',
      { assetId: { type: 'string', description: 'Existing audio asset id from the scene assets list.' }, timelineId, startMs: time, name: { type: 'string', description: 'Optional display name for the new audio clip.' }, layerId }, ['assetId', 'timelineId'], (p, scene) => {
        const asset = scene.assets.find(a => a.id === p.assetId && a.type === 'audio')
        if (!asset) throw new Error('Audio asset not found')
        return makeAddAudioClipCmd(asset, p)
      })
    audioAction('set_audio_gain', 'Set gain in dB (-60..12). If gain is animated, supply timeMs (and optional timelineId) to key the value at that time. Mute is separate; existing automation is preserved.',
      { layerId, gainDb: { type: 'number', minimum: -60, maximum: 12, description: 'Gain in decibels, -60..12; 0 dB is unity gain.' }, muted: { type: 'boolean', description: 'Mute without changing gain; omit to retain the current mute state.' }, timeMs: time, timelineId }, ['layerId', 'gainDb'], (p, scene) => {
        const layer = scene.layers.find(layer => layer.id === p.layerId && layer.type === 'audio')
        const target = `layers.${p.layerId}.audio.volume`
        const candidates = scene.timelines.filter(t => t.tracks.some(track => track.target === target))
        const timeline = scene.timelines.find(t => t.id === (p.timelineId ?? layer?.audio?.timelineId)) ?? (candidates.length === 1 ? candidates[0] : undefined)
        if (p.timelineId && !scene.timelines.some(t => t.id === p.timelineId)) throw new Error('Audio timeline not found')
        if (!timeline && candidates.length > 1) throw new Error('Choose timelineId for the animated gain')
        const animated = timeline?.tracks.some(t => t.target === target)
        if (animated || p.timeMs !== undefined) {
          if (p.timeMs === undefined) throw new Error('Gain is animated; supply timeMs to edit a gain keyframe')
          if (!timeline) throw new Error('Choose timelineId to add a gain keyframe')
          return makeBatchCmd('Set Audio Gain Key', [makeSetAudioGainKeyCmd(p.layerId, p.timeMs, dbToGain(p.gainDb), { timelineId: timeline.id }),
            ...(p.muted === undefined ? [] : [makePatchAudioClipCmd(p.layerId, { muted: p.muted })])])
        }
        return makePatchAudioClipCmd(p.layerId, { volume: dbToGain(p.gainDb), ...(p.muted === undefined ? {} : { muted: p.muted }) })
      })
    audioAction('set_audio_fades', 'Set non-destructive linear fade-in/out durations in milliseconds. The envelope multiplies gain automation.',
      { layerId, fadeInMs: time, fadeOutMs: time }, ['layerId'], p => {
        if (p.fadeInMs === undefined && p.fadeOutMs === undefined) throw new Error('Supply fadeInMs or fadeOutMs')
        return makePatchAudioClipCmd(p.layerId, { ...(p.fadeInMs === undefined ? {} : { fadeInMs: p.fadeInMs }), ...(p.fadeOutMs === undefined ? {} : { fadeOutMs: p.fadeOutMs }) })
      })
    audioAction('move_audio_clip', 'Move a clip without changing its source-in. Moves only its owning timeline gain automation, in one undo step.',
      { layerId, startMs: time }, ['layerId', 'startMs'], p => makeMoveAudioClipCmd(p.layerId, p.startMs))
    audioAction('trim_audio_clip', 'Non-destructively trim timeline clip edges. Left trim advances source-in by the same amount; source limits are enforced.',
      { layerId, startMs: time, endMs: time, timelineId }, ['layerId'], p => {
        if (p.startMs === undefined && p.endMs === undefined) throw new Error('Supply startMs or endMs')
        return makeTrimAudioClipCmd(p.layerId, { startMs: p.startMs, endMs: p.endMs }, { timelineId: p.timelineId })
      })
    audioAction('split_audio_clip', 'Split an audio clip at timeline time. Shares the source asset, advances the right source-in, preserves gain/fades, and is one undo step.',
      { layerId, timeMs: time, timelineId, rightLayerId: { type: 'string', description: 'Optional unique id for the new right-hand clip; generated when omitted.' } }, ['layerId', 'timeMs'], p =>
        makeSplitAudioClipCmd(p.layerId, p.timeMs, { timelineId: p.timelineId, rightLayerId: p.rightLayerId }))
    audioAction('patch_audio_clip', 'Validate and patch audio clip settings (linear volume 0..4, mute, loop, pan -1..1, fades, source-in, timeline ownership). Use set_audio_gain for dB.',
      { layerId, patch: { type: 'object', description: 'Audio settings to update; omitted settings are retained. Unknown settings are rejected.' }, timelineId }, ['layerId', 'patch'], p => makePatchAudioClipCmd(p.layerId, p.patch, { timelineId: p.timelineId }))
    const register = (name: string, description: string, properties: Record<string, any>, required: string[], run: (p: any, api: SceneAPI, scene: ChronoScene) => void) => {
      actionRegistry.register({ id: `mcp.${name}`, toolName: name, description, parameters: { type: 'object', properties, required }, toCommand: (p, scene) => scripted(name, scene, api => run(p, api, scene)) })
    }
    register('create_object', 'Create one registry-kind Layer with nested source data in one undo step. Use this for kinds discovered in get_capabilities; add_layer is the legacy flat-field creator, while add_spline/add_path offer geometry-specific setup. patch shallowly replaces nested fields on the new default.', { kind: { ...str, description: 'Exact registered kind returned by get_capabilities.objectKinds.' }, patch: layerPatchSchema() }, ['kind'], (p, api) => { api.add(p.kind).set(p.patch ?? {}) })
    register('patch_object', 'Shallowly replace specified fields on an existing Layer in one undo step. Nested objects replace in full; read the layer and include siblings to preserve them. For a safe recursive object merge use layer.patch in run_script. update_layer is the legacy flat-field setter.', { layerId, patch: layerPatchSchema() }, ['layerId', 'patch'], (p, api) => {
      const layer = api.get(p.layerId)
      if (!layer) throw new Error('Layer not found')
      if ('id' in p.patch || 'type' in p.patch) throw new Error('Cannot change object id or type')
      if ('style' in p.patch) {
        const before = layer.data
        assertChangedGradientPaint(before, { ...before, style: p.patch.style })
      }
      layer.set(p.patch)
    })
    register('update_model3d', 'Deep-merge static boxed 3D model pose, camera and lighting settings, with optional outer 2D box size. Omitted fields and source asset identity remain unchanged. One Undo step; internal model channels are not keyed on the main 2D Timeline.',
      { layerId, patch: { ...model3dPatchSchema(), description: 'Partial internal model placement, camera or lighting. Rotation, yaw, pitch and FOV are degrees; coordinates use normalized presentation units. Omit when changing only the box.' }, box: model3dBoxSchema() },
      ['layerId'], (p, api) => {
        const layer = api.get(p.layerId)
        if (!layer) throw new Error('Layer not found')
        const next = patchModelPresentation(layer.data, p.patch ?? {}, p.box)
        layer.set({ model3d: next.model3d, ...(p.box ? { size: next.size } : {}) })
      })
    register('edit_motion_blur_bake', 'Bake live Motion Blur to editable delayed trails or unbake the verified group. Target the original 2D layer. Rejects changed membership. One Undo step.', {
      layerId, operation: { type: 'string', enum: ['bake','unbake'], description: 'Create trails or clear the owned group.' },
    }, ['layerId','operation'], (p, api) => api.editMotionBlurBake(p.layerId, p.operation))
    register('update_timeline', 'Shallowly update one existing timeline in one undo step. Fields/arrays supplied in patch replace in full; id and tracks remain unchanged. Use update_track for track data. durationMs, marker and segment times are timeline-local milliseconds.', { timelineId, patch: { ...obj, description: 'Partial Timeline fields excluding id/tracks: durationMs, loop, pingPong, autoplay, workArea, layerIds, markers, segments or events. Read current arrays before replacement; omitted fields remain unchanged.' } }, ['timelineId', 'patch'], (p, api) => api.timeline(p.timelineId).set(p.patch))
    register('clone_timeline', 'Duplicate an animation including keyframes, curves, modifiers, events and segments with a new timeline id.', { timelineId, newId: str }, ['timelineId', 'newId'], (p, api) => { api.cloneTimeline(p.timelineId, p.newId) })
    register('delete_timeline', 'Delete one timeline. Refuses timelines used by state machines or audio clips.', { timelineId }, ['timelineId'], (p, api) => api.deleteTimeline(p.timelineId))
    register('set_keyframes', 'Upsert individual keys on an existing explicit timeline and Layer property in one undo step; keys at other times remain. Unlike add_keyframes, the timeline must already exist and addressing uses layerId/property. New keys default to linear easing on the starting key. Exact-time updates preserve existing IDs, tangents, segment settings and omitted easing; explicit easing replaces it. Equality uses 1e-6 ms and neighbouring keys remain separate; use update_track only for intentional complete key-array replacement.', { timelineId, layerId, property: { ...str, description: 'Layer-relative source property path, e.g. transform.x or style.fill.color; no layers.<id> prefix.' }, keyframes: { type: 'array', description: 'Keys to upsert; the native key command owns time collision handling. An empty array is a no-op.', items: keyframeInputSchema() } }, ['timelineId', 'layerId', 'property', 'keyframes'], (p, api) => {
      if (!api.get(p.layerId)) throw new Error('Layer not found')
      const tl = api.timeline(p.timelineId)
      for (const key of p.keyframes) tl.key(p.layerId, p.property, key.timeMs, key.value, key.easing)
    })
    register('update_track', 'Shallowly configure one track on an existing timeline, creating an empty track if absent. Each provided field replaces in full, including keyframes/controller/modifiers. Prefer set_keyframes for individual key upserts and add_modifier to append one modifier. One undo step.', { timelineId, target, patch: trackPatchSchema() }, ['timelineId', 'target', 'patch'], (p, api) => { api.timeline(p.timelineId).track(p.target, p.patch) })
    register('remove_track', 'Remove an animation track from an explicit timeline.', { timelineId, target }, ['timelineId', 'target'], (p, api) => { api.timeline(p.timelineId).removeTrack(p.target) })
    actionRegistry.register<{ timelineId: string; edit: unknown }>({ id: 'mcp.editTimelineItem', toolName: 'edit_timeline_item',
      description: 'Add, update or remove a single marker or event by stable ID in one Undo. Local times in milliseconds. Omitted fields and unrelated entries survive.',
      parameters: { type: 'object', properties: { timelineId, edit: timelineItemSchema }, required: ['timelineId', 'edit'] },
      toCommand: (args, scene) => timelineItemCommand(scene, args.timelineId, args.edit) })
    actionRegistry.register<{ timelineId: string; edit: unknown }>({ id: 'mcp.editTimelineKeys', toolName: 'edit_timeline_keys',
      description: 'Paste at timeMs, scale, stagger, alignToFrame, mirrorTiming, reverseValues, flatten, move or delete exact key IDs on one Timeline, or toggle one layer property at an exact Timeline-local time. Moves are simultaneous and reject occupied destinations. Toggle removes the matching key within 1e-6 ms, otherwise uses an explicit value or samples the authored channel. One Undo step.',
      parameters: { type: 'object', properties: { timelineId, edit: timelineKeyEditSchema }, required: ['timelineId', 'edit'] },
      toCommand: (args, scene) => prepareTimelineKeyEdit(scene, args.timelineId, args.edit) })
    actionRegistry.register<{ timelineId: string; layerId: string; delta: { x: number; y: number } }>({ id: 'mcp.offsetLayerPosition', toolName: 'offset_layer_position',
      description: 'Apply the viewport Manual move semantics. Shift one editable layer’s base position and all its existing X/Y keys on the owning Timeline by the same parent-space pixel delta. Never inserts keys. One Undo step.',
      parameters: { type: 'object', properties: { timelineId, layerId, delta: {
        type: 'object', description: 'Layer parent-space displacement in pixels.', properties: {
          x: { ...num, description: 'Horizontal displacement in pixels.' }, y: { ...num, description: 'Vertical displacement in pixels.' },
        }, required: ['x', 'y'], additionalProperties: false,
      } }, required: ['timelineId', 'layerId', 'delta'] },
      toCommand: (args, scene) => prepareLayerPositionOffset(scene, args.timelineId, args.layerId, args.delta) })
    register('add_modifier', 'Append a scalar numeric modifier to one track, creating an empty track if needed, in one undo step. Registered kinds/default parameters are described in modifier. Track timeWarp is configured with update_track; legacy modifier kind timeWarp is a no-op.', { timelineId, target, modifier: modifierSchema() }, ['timelineId', 'target', 'modifier'], (p, api) => { api.timeline(p.timelineId).modifier(p.target, p.modifier) })
    register('bake_track', 'Convert a scalar numeric track to linear keys in a local-ms window (default full timeline). Removes controller/OOR/modifiers/time remapping globally; keeps unrelated metadata and keys outside the window. FPS is positive up to 240; tolerance 0..1 bounds normalized vertical simplification error at samples, not continuous error. At most 20000 samples; rejects stale/non-finite source. One undo.', { timelineId, target, fps: { ...num, exclusiveMinimum: 0, maximum: 240, description: 'Samples per second, greater than zero up to 240; default 60.' }, tolerance: { ...num, minimum: 0, maximum: 1, description: 'Normalized vertical simplification error at sampled points, 0..1; default 0.005.' }, startMs: { ...num, minimum: 0, description: 'Local timeline start time in milliseconds; defaults to zero.' }, endMs: { ...num, minimum: 0, description: 'Local timeline end time in milliseconds; defaults to timeline duration.' } }, ['timelineId', 'target'], (p, api) => { api.timeline(p.timelineId).bake(p.target, p.fps, p.tolerance, { startMs: p.startMs, endMs: p.endMs }) })
    actionRegistry.register({ id: 'mcp.particleNodeCatalog', toolName: 'get_particle_node_catalog', description: 'Read particle node port signatures, SI parameters/defaults and 2D-specific graph extensions. Graph execution validation remains separate from editable drafts.', parameters: { type: 'object', properties: {} }, read: () => JSON.stringify(PARTICLE_NODE_KINDS.map(kind => ({ kind,
      definition: particleNodeDefinition({ id: 'catalog', kind }), parameters: particleParameterSchema(kind), defaults2d: defaultParticleParameters(kind, 2),
      ...(kind === 'output.distanceToPoint' ? { spatialModes: ['plane2d'] } : { defaults3d: defaultParticleParameters(kind, 3) }),
    }))) })
    register('edit_particle_graph', 'Edit an existing versioned particle graph atomically using the same typed transaction as the native editor. Invalid types/cycles preserve source; incomplete drafts remain editable.', { layerId, edit: { ...describeParticleSchema(particleGraphEditSchema), description: 'One atomic typed graph edit shared with the native editor. External copy/paste bindings are preserved.' } }, ['layerId', 'edit'], (p, api) => {
      const layer = api.get(p.layerId)
      if (!layer) throw new Error('Particle layer is missing')
      layer.particles.editGraph(p.edit)
    })
    register('configure_particles', 'Deep-merge ParticleEmitterData on an existing emitter in one undo step. Objects merge, arrays/scalars replace; layer transform and unrelated data remain. Use for emitter, life gradients, motion modifiers and rendering settings, not a new emitter or a fluid/rigid-body solver.', { layerId, config: particlePatchSchema() }, ['layerId', 'config'], (p, api) => {
      const handle = api.get(p.layerId)
      if (!handle || handle.type !== 'particleEmitter') throw new Error('Particle emitter not found')
      handle.configureParticles(p.config)
    })
    const drawLimit = { type: 'integer', minimum: 0, maximum: MAX_PARTICLE_DISPLAY_LIMIT }
    register('set_particle_appearance', 'Set validated draw-only artwork and display limits on an existing 2D particle graph. Physics, IDs and accepted playback remain unchanged.', {
      layerId,
      source: { description: 'Use a built-in particle shape, a supported vector layer, or an existing image asset.', anyOf: [
        { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { const: 'primitive', description: 'Use the emitter’s built-in particle shape.' } } },
        { type: 'object', additionalProperties: false, required: ['kind', 'layerId'], properties: {
          kind: { const: 'sceneLayer', description: 'Use a compatible layer’s intrinsic vector artwork.' }, layerId } },
        { type: 'object', additionalProperties: false, required: ['kind', 'assetId'], properties: {
          kind: { const: 'image', description: 'Use an existing imported image asset.' }, assetId: { type: 'string', minLength: 1, maxLength: 256, description: 'Stable scene image asset ID.' } } },
      ] },
      displayLimits: { type: 'object', description: 'Independent viewport and final particle submission caps.', additionalProperties: false,
        required: ['viewport', 'final'], properties: {
          viewport: { ...drawLimit, description: 'Maximum drawn particles in the editor viewport. Zero hides the art.' },
          final: { ...drawLimit, description: 'Maximum drawn particles in prepared final raster output. Zero hides the art.' },
        } },
    }, ['layerId'], (p, api) => {
      const layer = api.get(p.layerId)
      if (!layer) throw new Error('Particle layer is missing')
      layer.particles.appearance({ ...(p.source === undefined ? {} : { source: p.source }), ...(p.displayLimits === undefined ? {} : { displayLimits: p.displayLimits }) })
    })
    registerMesh2DAppearanceActions(actionRegistry)
    registerDynamicMeshActions(actionRegistry)
    registerMeshSkinActions(actionRegistry)
    registerRigBoneActions(actionRegistry)
    registerDepth25DActions(actionRegistry)
    registerLayerAppearanceActions(actionRegistry)
    registerMeasurementActions(actionRegistry)
    registerPhysicsWorldActions(actionRegistry)
    registerSimulationFamilyActions(actionRegistry)
    registerMesh2DModelingActions(actionRegistry)
    registerModel3DExtrudeActions(actionRegistry)
    registerModel3DPolyEditActions(actionRegistry)
    registerModel3DMeshTransferActions(actionRegistry)
    registerModel3DStackActions(actionRegistry)
    registerModel3DObjectCopyActions(actionRegistry)
    registerModel3DObjectArrayActions(actionRegistry)
    registerModelAnimationActions(actionRegistry)
    registerModel3DUvActions(actionRegistry)
    registerModel3DObjectActions(actionRegistry)
    registerModelRigControlActions(actionRegistry)
    register('edit_entity', 'Add, shallow-update or remove an authored parameter, trigger, binding, wire or state machine by id. Add requires a unique id; update/remove require an existing id. value arrays/nested objects replace existing values and id stays fixed. Prefer the dedicated add_* tools for initial creation; control_runtime changes live values without changing authored defaults.', {
      collection: { type: 'string', enum: ['parameters', 'triggers', 'bindings', 'parameterWires', 'stateMachines'], description: 'Scene collection containing the record; read current records with get_scene.' },
      operation: { type: 'string', enum: ['add', 'update', 'remove'], description: 'add inserts a new record, update merges top-level fields, remove deletes it.' },
      id: { type: 'string', description: 'Stable record id, unique in this collection. For state-machine changes, keep referenced timelines/states consistent.' },
      value: { type: 'object', description: 'Record fields for add, or shallow partial fields for update. Ignored for remove; use the current model fields from get_scene.' },
    }, ['collection', 'operation', 'id'], () => {})
    const entity = actionRegistry.get('edit_entity')!
    entity.toCommand = (p: { collection: ScriptEntityCollection; operation: ScriptEntityOperation; id: string; value?: Record<string, unknown> }) =>
      makeScriptEntityEditCmd(p.collection, p.operation, p.id, p.value)
    actionRegistry.register({ id: 'wire.listParameters', toolName: 'list_wire_parameters',
      description: 'Read the typed scene parameter sources and layer source/target paths for Wire Parameters. Optional layerId narrows the catalogue.',
      parameters: { type: 'object', properties: { layerId } },
      read: (p: { layerId?: string }, scene) => JSON.stringify(describeWireChannels(scene, p.layerId)) })
    actionRegistry.register({ id: 'mcp.listTimelines', toolName: 'list_timelines', description: 'Read all timeline records, including duration, loop settings, tracks, segments and events, as a JSON-encoded content string. Use describe_timeline for a shorter track/keyframe summary or get_scene for timelines with the rest of the scene.', parameters: { type: 'object', properties: {} }, read: (_, scene) => JSON.stringify(scene.timelines) })
    actionRegistry.register({ id: 'mcp.group', toolName: 'group_layers', description: 'Wrap existing layers under a new identity-transform group. Returns its id in addedLayerIds. Existing local transforms are retained, so grouping layers from differently transformed parents may change their appearance. Prefer siblings with a common parent; use ungroup_layer to dissolve a group, or patch_object for explicit parent changes.', parameters: { type: 'object', required: ['layerIds'], properties: { layerIds: { type: 'array', items: { type: 'string' }, description: 'Nonempty array of existing layer ids to group. Array order does not change the authored scene stacking order.' } } }, toCommand: (p: any, scene) => {
      if (!p.layerIds.length || p.layerIds.some((id: string) => !scene.layers.some(l => l.id === id))) throw new Error('Layer ids must exist')
      return makeGroupCmd(p.layerIds)
    } })
    actionRegistry.register({ id: 'mcp.ungroup', toolName: 'ungroup_layer', description: 'Remove an existing group and promote its children to its parent. Bakes the static group transform into children and copies group property keys where a child lacks its own track. This is not general animation/compositing equivalence for complex groups; inspect render_preview afterwards. Use group_layers to create a group or delete_layer to remove it and its descendants.', parameters: { type: 'object', required: ['layerId'], properties: { layerId } }, toCommand: (p: any, scene) => {
      const group = scene.layers.find(l => l.id === p.layerId)
      if (group?.type !== 'group') throw new Error('Group not found')
      return makeUngroupCmd(scene, group.id)
    } } as ActionDef<any>)
  })
}
