import type { FaceChannel } from './modelFaceSource'

/** Single-letter cues shared by private notes and the public command schema. */
export const SPEECH_NOTE_LETTERS = Array.from('aAeEoOöÖuUüÜmMbBpPiİıI-')
export type SpeechPose = Partial<Record<Extract<FaceChannel,'jawOpen'|'viseme.AA'|'viseme.MBP'|'viseme.O'>, number>>
export type SpeechMark = { letter:string; startMs:number; endMs:number }
export type SpeechShape = 'closed'|'open'|'rounded'|'dotted'|'dotless'|'rest'

/** Turkish lowercasing keeps I and İ distinct. A pause or unsupported
 * consonant uses the rig's quiet pose, never an inferred new binding. */
export function speechShape(letter:string):SpeechShape {
  switch (letter.toLocaleLowerCase('tr')) {
    case 'm': case 'b': case 'p': return 'closed'
    case 'a': case 'e': return 'open'
    case 'o': case 'ö': case 'u': case 'ü': return 'rounded'
    case 'i': return 'dotted'
    case 'ı': return 'dotless'
    default: return 'rest'
  }
}

/** Propose sparse private-clip poses from ordered, non-overlapping character
 * intervals. Silence at clip boundaries is caller-owned. A labial closes at
 * onset and holds until the final covered frame. Other sounds peak midway.
 * When frames coincide the closure wins, otherwise the later mark wins.
 * Calibration belongs to the caller. No audio, rig or timeline is changed. */
export function suggestSpeechKeys(marks:readonly SpeechMark[], calibration:Readonly<Record<SpeechShape,SpeechPose>>,
  fps:number, startFrame:number) {
  if (!Number.isFinite(fps) || fps<1 || fps>120 || !Number.isSafeInteger(startFrame) || startFrame<0)
    throw Error('Choose a valid frame rate and non-negative starting frame.')
  const keys = new Map<number,{shape:SpeechShape; pose:SpeechPose}>()
  let last = 0
  for (const {letter,startMs,endMs} of marks) {
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs<last || endMs<startMs ||
      endMs>86400000 || Array.from(letter).length!==1) throw Error('Invalid or overlapping speech mark.')
    last = endMs
    const shape = speechShape(letter)
    const pose = calibration[shape]
    if (!pose || Object.values(pose).some(v=>!Number.isFinite(v) || v<0 || v>1)) throw Error('Invalid speech pose.')
    const frames = shape==='closed'
      ? [Math.round(startMs*fps/1000),Math.max(Math.round(startMs*fps/1000),Math.ceil(endMs*fps/1000)-1)]
      : [Math.round((startMs+endMs)*fps/2000)]
    for (const offset of frames) {
      const frame = startFrame + offset
      if (keys.get(frame)?.shape!=='closed') keys.set(frame,{shape,pose:{...pose}})
    }
  }
  return Array.from(keys,([frame,key])=>({frame,...key})).sort((a,b)=>a.frame-b.frame)
}
