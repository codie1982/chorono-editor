import type { ChronoScene, Timeline } from '../../types'
import { boundedKeyTime, sameKeyTime } from '../../timeline/authoring/keyTimePolicy'
import { modelFaceValuePath } from '../../model3d/animation/modelCharacterPath'
import { maskedFacePose } from '../../model3d/animation/modelCharacterPose'
import { evaluateModelDetailFrame } from '../../model3d/animation/evaluateModelDetailFrame'
import { modelWireTargetPaths } from '../../model3d/wiring/modelWireSource'
import { SPEECH_NOTE_LETTERS, speechShape } from '../../model3d/face/speechKeys'
import type { FaceKey } from '../../model3d/face/helpers/source'
import { applyModelPoseAtTime } from './modelCharacterPoseCommand'

export interface SpeechPoseRequest {
  instanceId: string
  poseId: string
  letter: string
  mask: FaceKey[]
  weight: number
}

/** A single Turkish letter on a private clip note is an explicit cue.
 * Hyphen is optional silence. Ordinary production notes never trigger keys. */
export function speechNoteTimes(clip: Timeline, letter:string) {
  const cue = (text:string)=>SPEECH_NOTE_LETTERS.includes(text) ? speechShape(text) : undefined
  const shape = cue(letter)
  if (!shape) throw Error('Choose a Turkish vowel, M/B/P or a dash for rest.')
  return (clip.markers ?? []).filter(m=>cue(m.label.trim())===shape)
    .map(m=>boundedKeyTime(m.timeMs,clip.durationMs)).sort((a,b)=>a-b)
    .filter((time,i,times)=>!i || !sameKeyTime(time,times[i-1]))
}

/** Author one user-selected shape at private clip note times. Blend against
 * the original sampled clip at each note, never a prior suggestion. A single
 * existing key in the mask protects that entire cue from regeneration.
 * No source is mutated. Validation or a writer conflict aborts the edit. */
export function applySpeechNotes(draft:ChronoScene, clipId:string, request:SpeechPoseRequest) {
  const {instanceId,poseId,mask,letter,weight} = request
  const layer = draft.layers[0], model = layer.model3d
  const clip = draft.timelines.find(c=>c.id===clipId)
  const actor = model?.content?.instances[instanceId]
  const pose = actor?.poseLibrary?.find(p=>p.id===poseId)
  if (!clip || !actor || actor.frozen || !pose || pose.revision!==actor.revision)
    throw Error('Select a private clip and an editable character with a saved pose.')
  const targets = new Set(mask.map(role=>'layers.'+layer.id+'.'+modelFaceValuePath(instanceId,role)))
  const tracks = clip.tracks.filter(t=>targets.has(t.target))
  const times = speechNoteTimes(clip,letter).filter(ms=>!tracks.some(t=>t.keyframes.some(k=>sameKeyTime(k.timeMs,ms))))
  if (!times.length) throw Error('No matching unkeyed notes. Existing keys are protected.')
  if (times.length>250) throw Error('Use at most 250 matching notes at once.')
  const input = {...draft,timelines:[clip],initialState:{activeClipId:clip.id}}
  const driven = modelWireTargetPaths(model)
  let result = draft
  for (const ms of times) {
    const sample = evaluateModelDetailFrame(input,layer.id,ms).layer.model3d?.content?.instances[instanceId]
    if (!sample) throw Error('The selected character cannot be sampled.')
    const values = maskedFacePose(sample,pose,mask,weight,driven,instanceId)
    result = applyModelPoseAtTime(result,instanceId,values,clipId,ms)
  }
  return result
}
