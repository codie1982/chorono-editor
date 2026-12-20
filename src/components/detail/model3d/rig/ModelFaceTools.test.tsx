import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { ModelNodeInfo } from '@/lib/model3d/content/types'
import { neutralFaceValues, type ModelFaceSettings } from '@/lib/model3d/face/modelFaceSource'
import { faceTests, faceTestPose, matchFaceTargets } from '@/lib/model3d/face/faceRigTools'
import { buildAdaGeometry } from '@/lib/model3d/face/geometry/adaGeometry'
import { ModelFaceTools } from './ModelFaceTools'

const origin = {x:0,y:0,z:0}
const node = (id:string,names:string[]):ModelNodeInfo => ({
  id,name:'Face',kind:'SkinnedMesh',parentId:null,materialIds:[],position:origin,rotation:origin,
  scale:{x:1,y:1,z:1},visible:true,morphTargets:names.map((name,index) => ({name,index,weight:0})),
})
const face:ModelFaceSettings = { values:{...neutralFaceValues(),jawOpen:.2},morphs:{},
  jaw:{ nodeId:'n68',axis:'x',degrees:6 } }

it('only proposes unique free names and preserves explicit assignments',() => {
  const nodes = [node('n1',['viseme_AA','eyeBlink.L','eyeBlink.R']),node('n2',['blinkLeft','smileRight'])]
  const before = {...face,morphs:{'mouthSmile.L':{nodeId:'n2',index:1}}}
  const result = matchFaceTargets(nodes,before)
  expect(result.matched).toEqual(['eyeBlink.R','viseme.AA'])
  expect(result.ambiguous).toEqual(['eyeBlink.L','mouthSmile.R'])
  expect(result.settings.morphs['viseme.AA']).toEqual({nodeId:'n1',index:0})
  expect(result.settings.morphs['mouthSmile.L']).toEqual(before.morphs['mouthSmile.L'])
  expect(before.morphs).toEqual({'mouthSmile.L':{nodeId:'n2',index:1}})
})

it('previews a blink independently, replaces a vowel and preserves the other region',() => {
  const nodes = [node('n1',['eyeBlink.L','eyeBlink.R','viseme.AA','viseme.O'])]
  const test = (label:string) => faceTests.find(t => t.label === label)!
  const mapped = matchFaceTargets(nodes,face).settings
  const blink = faceTestPose(mapped,test('Blink L'))!
  expect(blink.values).toMatchObject({'eyeBlink.L':1,'eyeBlink.R':0,jawOpen:.2})
  const round = faceTestPose(faceTestPose(blink,test('AA'))!,test('O'))!
  expect(round.values).toMatchObject({'viseme.AA':0,'viseme.O':1,'eyeBlink.L':1,jawOpen:0})
  expect(faceTestPose(mapped,test('Smile'))).toBeUndefined()
})

it('routes Face tab buttons through the preview callback and disables unsupported tests',() => {
  const edit = vi.fn()
  const tree = create(<ModelFaceTools face={face} edit={edit} nodes={[node('n3',['eyeBlinkLeft'])]}/>)
  try {
    const buttons = tree.root.findAllByType('button')
    expect(buttons.find(b=>b.children.join('')==='Blink L')!.props.disabled).toBe(true)
    act(() => buttons.find(b=>b.children.join('').startsWith('Match named'))!.props.onClick())
    expect(edit.mock.calls[0][0].morphs['eyeBlink.L']).toEqual({nodeId:'n3',index:0})
    act(() => buttons.find(b=>b.children.join('')==='Open jaw')!.props.onClick())
    expect(edit.mock.calls[1][0].values.jawOpen).toBe(1)
    expect(face.values.jawOpen).toBe(.2)
  } finally {tree.unmount()}
})

it('rejects another topology and invalid calibration without modifying the source',async () => {
  const input = Uint8Array.of(1,2,3).buffer
  await expect(buildAdaGeometry(input)).rejects.toThrow(/unmodified/)
  await expect(buildAdaGeometry(input,{irisPercent:0,lipPercent:100})).rejects.toThrow(/iris size/)
  expect(Array.from(new Uint8Array(input))).toEqual([1,2,3])
})
