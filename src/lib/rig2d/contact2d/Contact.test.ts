import { describe,it,expect } from 'vitest'
import { emptyScene,newRectLayer } from '../../defaults'
import type { ChronoScene,Layer } from '../../types'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { makePivotCommand } from '../commands'
import { readJoint } from '../pose'
import { makeFootContactCommand } from './commands'
import { footPlantWeight } from './frame'
import { assertSceneContacts } from './validation'
import { remapCloneLayerReferences } from '../../clone/CloneReferenceRemapper'
import { makeDeleteLayersCmd } from '../../editor/commands-layer'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { resolvePlanarLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'

import { contactFixture } from './__tests__/contactFixture'

function plant(scene:ChronoScene,time=100){return makeFootContactCommand(scene,'foot',{kind:'plant',surfaceId:'floor',holdMs:800,approachMs:100,departMs:100,snapDistancePx:100},time,evaluateSceneFrame(scene,time)).execute(scene)}
const pose=(scene:ChronoScene,time:number,id='foot',extra=new Map<string,number>())=>readJoint(scene.layers.find(l=>l.id===id)!,evaluateSceneFrame(scene,time,{baseOverrides:extra}).overrides)

describe('explicit planar foot contact',()=>{
  it('locks the stance, smoothly releases, and gives identical random-seek frames',()=>{
    const original=contactFixture(),scene=plant(original),input=new Map([['layers.foot.transform.x',180]])
    expect(pose(scene,500,'foot',input).pivot.x).toBeCloseTo(100,10)
    expect(pose(scene,950,'foot',input).pivot.x).toBeCloseTo(140,10)
    expect(pose(scene,1000,'foot',input).pivot.x).toBe(180)
    expect(pose(scene,50,'foot',input).pivot.x).toBeCloseTo(140,10)
    for(const time of [700,20,400,999,100])expect(pose(scene,time,'foot',input)).toEqual(pose(scene,time,'foot',input))
    expect(original.layers.find(l=>l.id==='foot')!.footContact2d).toBeUndefined()
    const stance=scene.layers.find(l=>l.id==='foot')!.footContact2d!.plants[0]
    expect(footPlantWeight(stance,-1)).toBeNull();expect(footPlantWeight(stance,900)).toEqual({weight:1,phase:'depart'})
  })
  it('follows a moving/rotating receiver in source space, independent of camera and zoom',()=>{
    const scene=plant(contactFixture()),input=new Map([['layers.floor.transform.x',40],['layers.floor.transform.rotationDeg',15]])
    const frame=evaluateSceneFrame(scene,500,{baseOverrides:input}),receiver=scene.layers.find(l=>l.id==='floor')!,foot=scene.layers.find(l=>l.id==='foot')!
    const expected=resolvePlanarLayerWorldMatrix(receiver,scene,500,frame.overrides).applyToPoint({x:100,y:0})
    const actual=resolvePlanarLayerWorldMatrix(foot,scene,500,frame.overrides).applyToPoint({x:0,y:0})
    expect(actual.x).toBeCloseTo(expected.x,9);expect(actual.y).toBeCloseTo(expected.y,9);expect(frame.contactIssues).toEqual([])
  })
  it('uses sole offset and preserves foot art alignment',()=>{
    let scene=contactFixture()
    scene=makeFootContactCommand(scene,'foot',{kind:'configure',soleOffset:{x:3,y:7},align:true},100,evaluateSceneFrame(scene,100)).execute(scene)
    scene=plant(scene)
    const input=new Map([['layers.floor.transform.rotationDeg',20]]),frame=evaluateSceneFrame(scene,500,{baseOverrides:input}),foot=scene.layers.find(l=>l.id==='foot')!,receiver=scene.layers.find(l=>l.id==='floor')!
    const sole=resolvePlanarLayerWorldMatrix(foot,scene,500,frame.overrides).applyToPoint({x:3,y:7}),support=resolvePlanarLayerWorldMatrix(receiver,scene,500,frame.overrides).applyToPoint({x:103,y:0})
    expect(sole.x).toBeCloseTo(support.x,9);expect(sole.y).toBeCloseTo(support.y,9)
  })
  it('compensates a reachable pelvis within the configured parent-Y bound',()=>{
    let scene=contactFixture()
    scene=makeFootContactCommand(scene,'foot',{kind:'configure',soleOffset:{x:0,y:0},align:true,pelvis:{layerId:'hip',maxOffsetPx:40}},100,evaluateSceneFrame(scene,100)).execute(scene)
    scene=plant(scene)
    const input=new Map([['layers.hip.transform.y',10]]),frame=evaluateSceneFrame(scene,500,{baseOverrides:input}),hip=readJoint(scene.layers.find(l=>l.id==='hip')!,frame.overrides)
    expect(hip.pivot.y).toBeGreaterThan(10);expect(hip.pivot.y).toBeLessThanOrEqual(50)
    const diagnostic=frame.ikDiagnostics.get('upper')!;expect(diagnostic.status).toBe('reached')
  })
  it('preserves exact source on Undo and survives portable parse, clone and receiver deletion',()=>{
    const scene=contactFixture(),command=makeFootContactCommand(scene,'foot',{kind:'plant',surfaceId:'floor',holdMs:800,approachMs:100,departMs:100,snapDistancePx:100},100,evaluateSceneFrame(scene,100)),next=command.execute(scene)
    expect(command.undo(next).layers).toBe(scene.layers)
    expect(parseSceneJson(JSON.stringify(next)).layers.find(l=>l.id==='foot')!.footContact2d).toEqual(next.layers.find(l=>l.id==='foot')!.footContact2d)
    const clone=remapCloneLayerReferences(next.layers.find(l=>l.id==='foot')!,{floor:'stone2',hip:'hip2'})
    expect(clone.footContact2d!.plants[0].surfaceId).toBe('stone2')
    const deleted=makeDeleteLayersCmd(['floor']).execute(next);expect(deleted.layers.find(l=>l.id==='foot')!.footContact2d!.plants).toEqual([])
  })
  it('rejects overlapping phases, wrong depth, degenerate supports and own-character feedback',()=>{
    const scene=plant(contactFixture())
    expect(()=>plant(scene,400)).toThrow(/overlap/)
    const tilted={...scene,layers:scene.layers.map(l=>l.id==='floor'?{...l,depth25d:{z:0,tiltXDeg:10}}:l)}
    expect(evaluateSceneFrame(tilted,500).contactIssues?.[0].message).toMatch(/tilted/)
    const wrong={...scene,layers:scene.layers.map(l=>l.id==='floor'?{...l,depth25d:{z:10}}:l)}
    expect(evaluateSceneFrame(wrong,500).contactIssues?.[0].message).toMatch(/same depth/)
    expect(()=>makeFootContactCommand(contactFixture(),'floor',{kind:'surface',surface:{version:1,kind:'segment',a:{x:0,y:0},b:{x:0,y:0}}},0,evaluateSceneFrame(contactFixture(),0))).toThrow(/degenerate/)
    expect(()=>assertSceneContacts({...scene,layers:scene.layers.map(l=>l.footContact2d?{...l,footContact2d:{...l.footContact2d,plants:[{...l.footContact2d.plants[0],surfaceT:2}]}}:l)})).toThrow()
  })
})
