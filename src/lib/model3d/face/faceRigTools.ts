import type { ModelNodeInfo } from '../content/types'
import { boundModelFaceChannels } from '../animation/modelCharacterPath'
import { FACE_MORPH_CHANNELS, neutralFaceValues, type FaceChannel, type FaceMorphChannel, type ModelFaceSettings } from './modelFaceSource'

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

const eyeRoles: FaceChannel[] = ['eyeBlink.L','eyeBlink.R','eyeLookX','eyeLookY']
const mouthRoles: FaceChannel[] = ['jawOpen','mouthSmile.L','mouthSmile.R','viseme.AA','viseme.O','viseme.MBP']
const regions = { eyes:eyeRoles, mouth:mouthRoles, brows:['browRaise.L','browRaise.R'], cheeks:['cheekPuff.L','cheekPuff.R'] } as const
type TestPose = { label:string; group:keyof typeof regions; values:Partial<Record<FaceChannel,number>> }
export const faceTests: TestPose[] = [
  {label:'Raise L',group:'brows',values:{'browRaise.L':1}},
  {label:'Raise R',group:'brows',values:{'browRaise.R':1}},
  {label:'Both brows',group:'brows',values:{'browRaise.L':1,'browRaise.R':1}},
  {label:'Puff L',group:'cheeks',values:{'cheekPuff.L':1}},
  {label:'Puff R',group:'cheeks',values:{'cheekPuff.R':1}},
  {label:'Both cheeks',group:'cheeks',values:{'cheekPuff.L':1,'cheekPuff.R':1}},
  {label:'Blink L',group:'eyes',values:{'eyeBlink.L':1}},
  {label:'Blink R',group:'eyes',values:{'eyeBlink.R':1}},
  {label:'Both lids',group:'eyes',values:{'eyeBlink.L':1,'eyeBlink.R':1}},
  {label:'Look left',group:'eyes',values:{eyeLookX:-1}},
  {label:'Look right',group:'eyes',values:{eyeLookX:1}},
  {label:'Open jaw',group:'mouth',values:{jawOpen:1}},
  {label:'Smile',group:'mouth',values:{'mouthSmile.L':1,'mouthSmile.R':1}},
  {label:'AA',group:'mouth',values:{'viseme.AA':1}},
  {label:'O',group:'mouth',values:{'viseme.O':1}},
  {label:'M/B/P',group:'mouth',values:{'viseme.MBP':1}},
]

/** Reset only the tested region. Return no action for a missing binding.
 * All groups can be combined without baking sampled clips or touching keys. */
export function faceTestPose(face: ModelFaceSettings,test: TestPose): ModelFaceSettings | undefined {
  const bound = new Set(boundModelFaceChannels(face))
  if (!Object.keys(test.values).every(key => bound.has(key as FaceChannel))) return
  const values = { ...neutralFaceValues(),...face.values }
  for (const role of regions[test.group])
    if (bound.has(role)) values[role] = test.values[role] ?? 0
  return { ...face,values }
}
