import type { ModelNodeInfo } from '../content/types'
import { FACE_MORPH_CHANNELS, neutralFaceValues, type FaceMorphChannel, type ModelFaceSettings } from './modelFaceSource'

const names: Record<FaceMorphChannel,readonly string[]> = {
  'eyeBlink.L':['eyeblinkl','eyeblinkleft','blinkleft'], 'eyeBlink.R':['eyeblinkr','eyeblinkright','blinkright'],
  'mouthSmile.L':['mouthsmilel','mouthsmileleft','smileleft'], 'mouthSmile.R':['mouthsmiler','mouthsmileright','smileright'],
  'browRaise.L':['browraisel','browraiseleft','browouterupleft'], 'browRaise.R':['browraiser','browraiseright','browouterupright'],
  'cheekPuff.L':['cheekpuffl','cheekpuffleft'], 'cheekPuff.R':['cheekpuffr','cheekpuffright'],
  'viseme.AA':['visemeaa'], 'viseme.O':['visemeo'], 'viseme.MBP':['visemembp'],
}

/** Suggest unambiguous named morphs for missing roles. Preserve existing
 * assignments and values. The host validates clip ownership on preview. */
export function matchFaceTargets(nodes: readonly ModelNodeInfo[], face: ModelFaceSettings) {
  const morphs = { ...face.morphs }
  const targets = nodes.flatMap(n => (n.morphTargets ?? []).map(m => ({
    nodeId:n.id,index:m.index,label:m.name.toLowerCase().replace(/[. _-]/g,''),
  })))
  const matched: FaceMorphChannel[] = [], ambiguous: FaceMorphChannel[] = []
  for (const role of FACE_MORPH_CHANNELS) {
    if (morphs[role]) continue
    const choices = targets.filter(t => names[role].includes(t.label))
    if (!choices.length) continue
    const { nodeId,index } = choices[0]
    if (choices.length !== 1 || Object.values(morphs).some(m => m.nodeId === nodeId && m.index === index)) {
      ambiguous.push(role)
      continue
    }
    matched.push(role)
    morphs[role] = {nodeId,index}
  }
  return { matched,ambiguous,settings:{ ...face,morphs,values:{ ...neutralFaceValues(),...face.values } } }
}
