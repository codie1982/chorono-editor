import { Bone, Euler, Group, type Object3D, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { applyModelFace } from './applyModelFace'
import { assertModelFaceSource, neutralFaceValues, type ModelFaceSettings } from './modelFaceSource'
import { boundModelFaceChannels } from '../animation/modelCharacterPath'
import type { ModelContentInstance } from '../content/types'

const eyes = {leftId:'n1',rightId:'n2', horizontal:{axis:'y',degrees:45},vertical:{axis:'x',degrees:-30},
  focus:{nodeId:'n0',offset:{x:0,y:.01,z:.15},forward:-1}} as const
const face: ModelFaceSettings = {eyes,morphs:{},values:{...neutralFaceValues(),eyeFocus:1}}

it('converges independently on the same transformed point and reports limits on both sides',()=>{
  const head = new Group(), left = new Bone(), right = new Bone()
  head.add(left,right)
  head.position.set(3,-1,2)
  head.rotation.set(.2,.1,-.3)
  left.position.x = .05
  right.position.x = -.05
  const nodes = new Map<string,Object3D>([['n0',head],['n1',left],['n2',right]])
  const lookup = (id:string)=>nodes.get(id)
  expect(applyModelFace(face,lookup)).toEqual([])
  const world = head.localToWorld(new Vector3(0,.01,.15))
  for (const eye of [left,right]) {
    const expected = world.clone().sub(eye.getWorldPosition(new Vector3())).normalize()
    expect(expected.distanceTo(eye.getWorldDirection(new Vector3()))).toBeLessThan(1e-10)
    eye.quaternion.identity()
  }
  expect(applyModelFace({...face,eyes:{...eyes,horizontal:{axis:'y',degrees:4}}},lookup)).toEqual(['n1','n2'])
  expect(new Euler().setFromQuaternion(left.quaternion,'YXZ').y).toBeCloseTo(-4*Math.PI/180,5)
  expect(new Euler().setFromQuaternion(right.quaternion,'YXZ').y).toBeCloseTo(4*Math.PI/180,5)
})

it('keeps old eyes manual, refuses self-targets, missing values and non-finite offsets',()=>{
  const instance = {revision:'asset',nodes:{n0:{},n1:{},n2:{}},
    face:{...face,version:1,assetRevision:'asset'}} as unknown as ModelContentInstance
  const manual = {...instance.face!,eyes:{...eyes,focus:undefined},values:{...face.values}}
  Reflect.deleteProperty(manual.values,'eyeFocus')
  expect(boundModelFaceChannels(manual)).not.toContain('eyeFocus')
  expect(()=>assertModelFaceSource({...instance,face:manual})).not.toThrow()
  expect(()=>assertModelFaceSource({...instance,face:{...manual,eyes}})).toThrow()
  for (const patch of [{nodeId:'n1'},{offset:{x:0,y:NaN,z:1}}])
    expect(()=>assertModelFaceSource({...instance,face:{...instance.face!,eyes:{...eyes,focus:{...eyes.focus,...patch}}}})).toThrow()
})
