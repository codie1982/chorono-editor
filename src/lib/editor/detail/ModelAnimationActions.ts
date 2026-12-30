import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { AIToolProperty } from '../../ai/types'
import { handleEasingSchema } from '../../animation/typedValueSchema'
import { isJointQuaternionTarget } from '../../animation/typedValues'
import { prepareDopeSheetEdit } from '../../dope-sheet/timeOperations'
import { makeAddMarkerCmd, makeDeleteMarkerCmd, makeUpdateMarkerCmd } from '../commands-timeline'
import { bakeModelMix, prepareModelMix, type ModelMix } from '../../model3d/animation/modelMixer'
import { sampleModelCrossfade } from '../../model3d/animation/modelCrossfade'
import { newMarker, nextKfId } from '../../defaults'
import { evaluateTrack } from '../../evaluator'
import { channelRange, modelChannels, sampleModelChannel } from '../../model3d/animation/modelChannels'
import { MODEL_CONTENT_ROOT } from '../../model3d/animation/ModelContentAnimation'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import { boundedKeyTime, sameKeyTime } from '../../timeline/authoring/keyTimePolicy'
import { prepareTimelineKeyEdit, timelineKeyEditSchema, type TimelineKeyEdit } from '../../timeline/authoring/editTimelineKeys'
import { prepareSetKey } from '../../timeline/authoring/setKey'
import { contentTimelineContext } from '../../timeline/authoring/TimelineAuthoringContext'
import { makeReplaceCurveKeysCmd } from '../../timeline/curveEditing'
import { generateCurveKeys, type CurveKeyGenerationOptions } from '../../timeline/curveKeyGeneration'
import { updateKfEasing } from '../../timeline/keyframeOps'
import type { AnimatableValue, ChronoScene, EasingDefinition, Timeline } from '../../types'
import { editableModelOwner, makeModel3DContentCommand, resolveModelOwner } from '../geometryAuthoring/Model3DContentCommand'
import { addModelClip, ModelClipDraft } from './ModelClipDraft'

import { SPEECH_NOTE_LETTERS } from '../../model3d/face/speechKeys'
import { applySpeechNotes, type SpeechPoseRequest } from './speechPoseCommand'

type ClipSettings = { name?: string; durationMs?: number; loop?: boolean }
type KeyInput = { timeMs: number; value: AnimatableValue; easing?: EasingDefinition | EasingDefinition['type'] }
type Preview = {toId:string;overlapMs:number}
type Edit =
  | ({operation:'speech_notes';clipId:string} & SpeechPoseRequest)
  | {operation:'mixdown';clipId:string;name:string;fps:number;mix:ModelMix}
  | {operation:'dope_time';clipId:string;kind:'insert-time'|'delete-time'|'reverse-time';properties:string[];startMs:number;endMs:number}
  | {operation:'note';clipId:string;id:string;label:string;timeMs:number}
  | {operation:'remove_note';clipId:string;id:string}
  | ({ operation: 'create_clip'; clipId: string } & ClipSettings)
  | ({ operation: 'configure_clip'; clipId: string } & ClipSettings)
  | { operation: 'delete_clip'; clipId: string }
  | { operation: 'activate_clip'; clipId: string | null }
  | { operation: 'upsert_keys'; clipId: string; property: string; keys: KeyInput[] }
  | { operation: 'edit_keys'; clipId: string; edit: TimelineKeyEdit }
  | ({ operation: 'generate_curve_keys'; clipId: string; property: string } & CurveKeyGenerationOptions)

const ownerId = { type: 'string', minLength: 1, maxLength: 128,
  description: 'Source Model3D layer ID or standalone projectModelScenes ID from get_scene.' }
const clipId = { type: 'string', minLength: 1, maxLength: 160, description: 'Stable private clip ID.' }
const property = { type: 'string', minLength: 1, maxLength: 500, description: 'Exact model3d.* path from get_model3d_animation.' }
const localMs = { type: 'number', minimum: 0, maximum: 86400000, description: 'Clip-local milliseconds.' }
const settings = { name: { type: 'string', minLength: 1, maxLength: 120 },
  durationMs: { ...localMs, minimum: 1 }, loop: { type: 'boolean', description: 'Repeat this clip during scene playback.' } }
const value: AIToolProperty = { description: 'Typed scalar, visibility, color or normalized joint quaternion.', anyOf: [
  { type: 'number' }, { type: 'string' }, { type: 'boolean' },
  { type: 'object', additionalProperties: false, required: ['x', 'y', 'z', 'w'],
    properties: Object.fromEntries(['x', 'y', 'z', 'w'].map(axis => [axis, { type: 'number', minimum: -1, maximum: 1, description: `Local quaternion ${axis} component.` }])) },
] }

/** Keep every write variant closed so unknown input cannot reach source data. */
function operation(name: Edit['operation'], fields: Record<string, AIToolProperty>, required: string[]): AIToolProperty {
  return { type: 'object', additionalProperties: false, properties: { operation: { enum: [name] }, clipId, ...fields },
    required: ['operation', 'clipId', ...required] }
}

const paths={type:'array',minItems:1,maxItems:256,uniqueItems:true,items:property,description:'Exact keyed model3d paths on this clip.'}
const mixSchema={type:'object',description:'Ordered private clips. Later strips have higher priority.',additionalProperties:false,required:['root','strips'],properties:{
  root:{enum:['scene','clip'],description:'Scene removes model placement translation from mixdown.'},
  strips:{type:'array',minItems:1,maxItems:32,description:'Rows in low to high priority order.',items:{type:'object',additionalProperties:false,
    required:['clipId','inMs','outMs','startMs','speed','repeats','curve','fadeMs'],properties:{
      clipId,inMs:localMs,outMs:localMs,startMs:localMs,fadeMs:localMs,mask:paths,
      repeats:{type:'integer',minimum:1,maximum:100,description:'Number of complete source cycles.'},
      speed:{type:'number',exclusiveMinimum:0,maximum:16,description:'Source seconds per output second.'},
      curve:{enum:['linear','smooth'],description:'Fade-in curve over fadeMs.'},
    }}}
}}
const editSchema = { description: 'One private clip or key operation.', anyOf: [
  operation('mixdown',{mix:mixSchema,name:settings.name,fps:{type:'number',minimum:1,maximum:120,description:'Keys per second plus endpoint.'}},['mix','name','fps']),
  operation('dope_time',{kind:{enum:['insert-time','delete-time','reverse-time'],description:'Ripple insert/delete, or reflect the keys.'},properties:paths,startMs:localMs,endMs:localMs},['kind','properties','startMs','endMs']),
  operation('note',{id:clipId,label:{type:'string',minLength:1,maxLength:120,description:'Note text.'},timeMs:localMs},['id','label','timeMs']),
  operation('speech_notes',{
    instanceId:ownerId,poseId:{...clipId,description:'Saved face pose ID from get_model3d_character.'},
    letter:{type:'string',enum:SPEECH_NOTE_LETTERS,description:'Match one-letter private notes by Turkish mouth shape. Dash selects rest.'},
    mask:{type:'array',minItems:1,maxItems:112,uniqueItems:true,items:{...property,description:'Bound face role or stable endpoint ID.'},description:'Bound role names or helper/input IDs included in the saved pose.'},
    weight:{type:'number',minimum:0,maximum:1,description:'Blend against the original clip at each note. Existing keys protect a note.'},
  },['instanceId','poseId','letter','mask','weight']),
  operation('remove_note',{id:clipId},['id']),
  operation('create_clip', settings, []),
  operation('configure_clip', settings, []),
  operation('delete_clip', {}, []),
  operation('activate_clip', { clipId: { description: 'Clip to use in scene playback. Null selects the static base.', anyOf: [clipId, { type: 'null' }] } }, []),
  operation('upsert_keys', { property, keys: { type: 'array', minItems: 1, maxItems: 250, description: 'New or updated keys on one model channel.',
    items: { type: 'object', additionalProperties: false, required: ['timeMs', 'value'],
      properties: { timeMs: localMs, value, easing: handleEasingSchema } } } }, ['property', 'keys']),
  operation('edit_keys', { edit: timelineKeyEditSchema }, ['edit']),
  operation('generate_curve_keys', {
    property, shape: { enum: ['sine', 'noise', 'expression'], description: 'Procedural offset sampled over the existing curve.' },
    startMs: { ...localMs, description: 'First retained boundary in clip-local milliseconds.' },
    endMs: { ...localMs, description: 'Last retained boundary in clip-local milliseconds.' },
    fps: { type: 'number', exclusiveMinimum: 0, maximum: 240, description: 'Sampling rate in frames per second.' },
    amplitude: { type: 'number', minimum: 0, description: 'Sine or noise amplitude in this channel’s authored units.' },
    frequency: { type: 'number', exclusiveMinimum: 0, description: 'Sine or noise frequency in Hz, below half the sampling rate.' },
    phaseDegrees: { type: 'number', description: 'Sine phase in degrees at the interval start.' },
    seed: { type: 'integer', minimum: -2147483648, maximum: 2147483647, description: 'Deterministic 32-bit noise seed.' },
    replaceInterior: { type: 'boolean', description: 'Replace existing interior keys when true. Keep both interval boundaries.' },
    formula: { type: 'string', minLength: 1, maxLength: 1024, description: 'Finite expression offset using value, timeSec, timeMs and timeNormalized.' },
  }, ['property', 'shape', 'startMs', 'endMs', 'fps', 'amplitude', 'frequency', 'phaseDegrees', 'seed', 'replaceInterior']),
] }

/** Read the private clip source and optionally sample authored overrides at
 * explicit clip-local milliseconds. No editor playhead or scene is changed. */
function inspectAnimation(scene: ChronoScene, id: string, requestedClip?: string, timeMs?: number, crossfade?:Preview, mix?:ModelMix) {
  if(crossfade || mix) {
    const {layer}=editableModelOwner(scene,id)
    const draft=new ModelClipDraft(scene,layer).initial
    const from=draft.timelines.find(t=>t.id===requestedClip),to=draft.timelines.find(t=>t.id===crossfade?.toId)
    if(timeMs===undefined || crossfade && mix)throw Error('Choose one preview and supply timeMs.')
    const compiled=mix && prepareModelMix(draft.layers[0],draft.timelines,mix)
    if(!compiled && (!from || !to || from===to))throw Error('Choose two different private clips.')
    const frame=compiled?compiled.sample(timeMs):sampleModelCrossfade(draft.layers[0],from!,to!,crossfade!.overlapMs,timeMs)
    return {ownerId:id,timeMs,values:Object.fromEntries(Array.from(frame,([path,v])=>[parseTrackTarget(path)!.propertyPath,v]))}
  }
  const { model } = resolveModelOwner(scene, id)
  const animation = model.version >= 2 ? model.animation : undefined
  const selectedId = requestedClip ?? (timeMs !== undefined ? animation?.activeClipId : undefined)
  const clip = animation?.clips.find(item => item.id === selectedId)
  if ((requestedClip !== undefined || timeMs !== undefined) && !clip) throw new Error('Choose an existing private 3D clip.')
  const values: Record<string, unknown> = {}
  if (clip && timeMs !== undefined) {
    const localTime = boundedKeyTime(timeMs, clip.durationMs)
    for (const track of clip.tracks) {
      const target = parseTrackTarget(track.target)
      const result = evaluateTrack(track, localTime)
      if (target?.entityId === MODEL_CONTENT_ROOT && result !== null) values[target.propertyPath] = sampleModelChannel(target.propertyPath, result)
    }
  }
  return { ownerId: id, activeClipId: animation?.activeClipId ?? null,
    clips: animation?.clips.map(({ id, name, durationMs, loop, tracks }) => ({ id, name, durationMs, loop, trackCount: tracks.length })) ?? [],
    channels: modelChannels(model).map(path => ({ path, ...(path.endsWith('.visible') || path.endsWith('.color')
      || isJointQuaternionTarget(path) ? {} : { range: channelRange(path) }) })),
    ...(clip && { clip }), ...(timeMs !== undefined && { timeMs, values }) }
}

/** Reuse the editor's isolated Draft Timeline, source schema and key commands.
 * Edits affect only the selected Model3D owner's private animation. */
function editAnimation(source: ChronoScene, id: string, edit: Edit) {
  const { layer } = editableModelOwner(source, id)
  const session = new ModelClipDraft(source, layer)
  const draft = session.initial
  const clip = draft.timelines.find(item => item.id === edit.clipId)
  let next: ChronoScene
  if(edit.operation==='mixdown')next=bakeModelMix(draft,edit.mix,edit.clipId,edit.name,edit.fps)
  else if (edit.operation === 'create_clip') {
    if (clip) throw new Error('A private clip already uses that ID.')
    next = addModelClip(session, undefined, { id: edit.clipId, name: edit.name, durationMs: edit.durationMs, loop: edit.loop }).execute(draft)
  } else {
    if (!clip && !(edit.operation === 'activate_clip' && edit.clipId === null)) throw new Error('The private clip does not exist.')
    if (edit.operation === 'activate_clip') next = { ...draft, initialState: { activeClipId: edit.clipId } }
    else if (edit.operation === 'delete_clip') next = { ...draft, timelines: draft.timelines.filter(item => item !== clip),
      initialState: { activeClipId: draft.initialState.activeClipId === edit.clipId ? null : draft.initialState.activeClipId } }
    else if (edit.operation === 'configure_clip') {
      const { name, durationMs, loop } = edit
      next = { ...draft, timelines: draft.timelines.map(item => item !== clip ? item : {
        ...item, ...(name !== undefined && { name: name.trim() }), ...(durationMs !== undefined && { durationMs }), ...(loop !== undefined && { loop }),
      }) }
    } else if(edit.operation==='dope_time'){
      const plan=prepareDopeSheetEdit(draft,clip!.id,edit.properties.map(p=>'layers.'+id+'.'+p),
        {kind:edit.kind,range:{startMs:edit.startMs,endMs:edit.endMs}},{context:contentTimelineContext(draft,id,clip!.id)})
      next=plan?.command.execute(draft)??draft
    } else if(edit.operation==='note' || edit.operation==='remove_note'){
      const marker=clip!.markers?.find(m=>m.id===edit.id)
      if(edit.operation==='remove_note'){
        if(!marker)throw Error('Missing clip note.')
        next=makeDeleteMarkerCmd(clip!.id,marker).execute(draft)
      }else{
        const label=edit.label.trim(),timeMs=boundedKeyTime(edit.timeMs,clip!.durationMs)
        if(!label)throw Error('Enter note text.')
        next=(marker?makeUpdateMarkerCmd(clip!.id,marker.id,{label:marker.label,timeMs:marker.timeMs},{label,timeMs})
          :makeAddMarkerCmd(clip!.id,{...newMarker(timeMs,label),id:edit.id})).execute(draft)
      }
    } else if (edit.operation==='speech_notes') next = applySpeechNotes(draft,clip!.id,edit)
    else next = editClipKeys(draft, id, clip!, edit)
  }
  const model = session.model(next)
  return makeModel3DContentCommand(source, id, 'Edit private 3D animation', previous =>
    JSON.stringify(previous) === JSON.stringify(model) ? previous : model)
}

/** Route exact identities through native key operations. Curve generation uses
 * the same bounded scalar sampler and key replacement as the Curve Editor. */
function editClipKeys(draft: ChronoScene, id: string, clip: Timeline,
  edit: Extract<Edit, { operation: 'edit_keys' | 'upsert_keys' | 'generate_curve_keys' }>): ChronoScene {
  const context = contentTimelineContext(draft, id, clip.id)
  if (edit.operation === 'edit_keys') {
    const input = edit.edit
    const remapped = input.operation === 'toggle' ? input : { ...input, keys: input.keys.map(key => {
      const target = parseTrackTarget(key.target)
      if (target?.entityType !== 'layer' || target.entityId !== MODEL_CONTENT_ROOT) throw new Error('Use a layers.content.* track target from the private clip.')
      return { ...key, target: `layers.${id}.${target.propertyPath}` }
    }) }
    return prepareTimelineKeyEdit(draft, clip.id, remapped, context).execute(draft)
  }
  const target = `layers.${id}.${edit.property}`
  if (edit.operation === 'generate_curve_keys') {
    const track = clip.tracks.find(item => item.target === target)
    if (!track) throw new Error('The private clip has no keyed curve on this channel.')
    const generated = generateCurveKeys(track, edit, nextKfId)
    return makeReplaceCurveKeysCmd(clip.id, track, generated.track, context).execute(draft)
  }
  let working = draft
  for (const key of edit.keys) {
    const plan = prepareSetKey(working, { timelineId: clip.id, timeMs: key.timeMs, context,
      layerIds: [id], keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, key.value]]) })
    if (!plan.command) throw new Error(plan.diagnostics.map(item => item.reason).join(' ') || 'This 3D channel cannot be keyed.')
    working = plan.command.execute(working)
    if (key.easing !== undefined) {
      const stored = working.timelines.find(item => item.id === clip.id)?.tracks.find(item => item.target === target)
        ?.keyframes.find(item => sameKeyTime(item.timeMs, plan.timeMs))
      if (!stored) throw new Error('The 3D key was not recorded.')
      const easing = typeof key.easing === 'string' ? { type: key.easing } : key.easing
      working = updateKfEasing(working, clip.id, target, stored.id, easing)
    }
  }
  return working
}

/** Advertise private 3D clip operations under the existing MCP source guard. */
export function registerModelAnimationActions(registry: ActionRegistry): void {
  registry.register<{ ownerId: string; clipId?: string; timeMs?: number; crossfade?:Preview; mix?:ModelMix }>({
    id: 'model3d.inspectAnimation', toolName: 'get_model3d_animation',
    description: 'List private 3D clips and keyable channels for a source model. Request clipId for exact keys or timeMs to sample authored overrides in clip-local milliseconds. Read-only.',
    parameters: { type: 'object', properties: { ownerId, clipId, timeMs: localMs, mix:mixSchema,
      crossfade:{type:'object',description:'Sample from clipId to toId using absolute timeMs.',additionalProperties:false,required:['toId','overlapMs'],properties:{toId:clipId,overlapMs:{...localMs,minimum:1}}} }, required: ['ownerId'] },
    read: (args, scene) => JSON.stringify(inspectAnimation(scene, args.ownerId, args.clipId, args.timeMs,args.crossfade,args.mix)),
  })
  registry.register<{ ownerId: string; edit: Edit }>({
    id: 'model3d.editAnimation', toolName: 'edit_model3d_animation',
    description: 'Create, configure, activate or delete a private 3D clip, upsert or move/delete/toggle keys, or generate scalar Sine/Noise/Expression keys. Keys use local ms. Each edit publishes one Undo with a fresh source read.',
    parameters: { type: 'object', properties: { ownerId, edit: editSchema }, required: ['ownerId', 'edit'] },
    toCommand: ({ ownerId: id, edit }, scene) => editAnimation(scene, id, edit),
  })
}
