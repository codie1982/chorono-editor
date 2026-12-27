import { Bone, Group, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { applyModelIk } from '../render/applyModelIk'
import { assertFootContacts, contactCues, sampleFootContact, type FootContact } from './footContacts'
import type { Model3DData } from '../types'
const origin = { x: 0, y: 0, z: 0 }
const row: FootContact = {
  mode: 'plant',
  propId: 'stone',
  id: 'step',
  startMs: 100,
  endMs: 500,
  releaseMs: 100,
  weight: 1,
  anchor: { x: 0, y: -1.6, z: 0 },
  sole: 0.1,
}
it('plants, releases to FK and replants without history or duplicate cues',()=>{
  const rows=[row,{...row,id:'next',startMs:700,endMs:1200,engageMs:200}]
  assertFootContacts(rows)
  expect([700,800,900,450,500,650,800,1150,1200].map(t=>sampleFootContact(rows,t)?.weight))
    .toEqual([0,.5,1,.5,undefined,undefined,.5,.5,undefined])
  expect(contactCues(rows,100,800)).toEqual([{id:'next',timeMs:700}])
  expect(()=>assertFootContacts([{...row,engageMs:301}])).toThrow()
})

it('locks in moving prop space under the scene transform with no accumulated drift', () => {
  const scene = new Group(),
    model = new Group(),
    hip = new Bone(),
    knee = new Bone(),
    foot = new Bone()
  scene.position.set(2, 1, 4)
  scene.add(model)
  model.add(hip)
  hip.add(knee)
  knee.add(foot)
  knee.position.y = foot.position.y = -1
  const ik = {
    tipId: 'n2',
    chainLength: 2 as const,
    targetOffset: origin,
    poleOffset: { ...origin, z: 1 },
    influence: 1,
    contacts: [row],
  }
  for (const timeMs of [100, 200, 400, 200, 110, 300, 100]) {
    hip.quaternion.identity()
    knee.quaternion.identity()
    const x = timeMs / 1000
    const data = {
      content: { timeMs },
      modeling: { objects: [{ id: 'stone', position: { ...origin, x }, rotation: origin, scale: 1 }] },
    } as unknown as Model3DData
    const guide = applyModelIk(model, foot, ik, data)
    expect(guide?.status).toBe('reached')
    const actual = foot.getWorldPosition(new Vector3())
    expect(actual.distanceTo(new Vector3(2 + x, -0.5, 4))).toBeLessThan(1e-6)
    expect(Math.max(0, -0.5 - actual.y)).toBeLessThan(1e-6)
  }
  for (const [y, status] of [
    [-2, 'straight-knee'],
    [-3, 'clamped'],
  ] as const) {
    hip.quaternion.identity()
    knee.quaternion.identity()
    expect(
      applyModelIk(model, foot, {
        ...ik,
        contacts: [{ ...row, startMs: 0, propId: undefined, sole: 0, anchor: { ...origin, y } }],
      })?.status
    ).toBe(status)
  }
})
it('compensates only IK rotation, including partial release under a rotated parent',()=>{
  const scene=new Group(),frame=new Group(),hip=new Bone(),knee=new Bone(),foot=new Bone()
  scene.rotation.y=.37
  scene.add(frame)
  frame.add(hip)
  hip.add(knee)
  knee.add(foot)
  knee.position.y=foot.position.y=-1
  foot.rotation.x=.15
  const incoming=foot.quaternion.clone()
  const expected=foot.getWorldQuaternion(incoming.clone())
  for(const timeMs of [100,450,500,100]){
    hip.quaternion.identity()
    knee.quaternion.identity()
    foot.quaternion.copy(incoming)
    const data={content:{timeMs}} as Model3DData
    const guide=applyModelIk(frame,foot,{tipId:'n2',chainLength:2,targetOffset:origin,
      poleOffset:{...origin,z:1},influence:1,contacts:[{...row,propId:undefined,preserveOrientation:true}]},data)
    expect(guide?.status).toBe(timeMs===100?'reached':timeMs===450?'blended':'disabled')
    expect(foot.getWorldQuaternion(incoming.clone()).angleTo(expected)).toBeLessThan(1e-7)
    if(timeMs===100)expect(foot.getWorldPosition(new Vector3()).distanceTo(new Vector3(0,-1.5,0))).toBeLessThan(1e-7)
  }
  expect(()=>assertFootContacts([{...row,preserveOrientation:1 as unknown as boolean}])).toThrow()
})

it('checks contacts, releases in the tail, emits a single cue and slides locally', () => {
  expect(contactCues([row], 0, 100)).toEqual([{ id: 'step', timeMs: 100 }])
  expect(contactCues([row], 100, 200)).toEqual([])
  expect(sampleFootContact([row], 450)?.weight).toBe(0.5)
  expect(sampleFootContact([row], 500)).toBeUndefined()
  expect(sampleFootContact([{ ...row, mode: 'free' }], 250)).toBeUndefined()
  expect(sampleFootContact([{ ...row, mode: 'slide', destination: { ...origin, x: 4 } }], 300)?.x).toBe(2)
  expect(() => assertFootContacts([row, { ...row, id: 'b' }])).toThrow()
  expect(() => assertFootContacts([row], {} as Model3DData)).toThrow(/Rebind/)
})
