import { describe,it,expect } from 'vitest'
import { contactFixture } from '../../rig2d/contact2d/__tests__/contactFixture'
import { makeFootContactCommand } from '../../rig2d/contact2d'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { remapCloneLayerReferences } from '../../clone/CloneReferenceRemapper'
import { makeSurfaceInkCommand,newSurfaceInk2D,surfaceInkStamps,assertSceneSurfaceInk } from '.'
import type { ChronoScene } from '../../types'

/** Two deliberately separated stance events; traces are source-derived, never
 * dependent on how many intermediate frames the renderer happened to visit. */
function fixture(){
  let scene=contactFixture()
  for(const time of [100,1100])scene=makeFootContactCommand(scene,'foot',{kind:'plant',surfaceId:'floor',holdMs:500,approachMs:0,departMs:0,snapDistancePx:100},time,evaluateSceneFrame(scene,time)).execute(scene)
  return makeSurfaceInkCommand(scene,'floor',{kind:'configure',patch:{}}).execute(scene)
}
const stamps=(s:ChronoScene,t:number)=>surfaceInkStamps(s,s.layers.find(l=>l.id==='floor')!,t)

describe('receiver-owned contact coverage',()=>{
  it('creates one stamp per stance, retains released marks and is independent of seek order',()=>{
    const scene=fixture(),snapshot=JSON.stringify(scene)
    expect(stamps(scene,99)).toEqual([])
    const first=stamps(scene,100);expect(first).toHaveLength(1)
    expect(stamps(scene,900)).toEqual(first)
    expect(stamps(scene,1800)).toHaveLength(2)
    for(const time of [1900,0,1500,599,1100,100])expect(stamps(scene,time)).toEqual(stamps(scene,time))
    expect(JSON.stringify(scene)).toBe(snapshot)
    const moved={...scene,layers:scene.layers.map(l=>l.id==='floor'?{...l,transform:{...l.transform,x:200,rotationDeg:30}}:l)}
    expect(stamps(moved,1500)).toEqual(stamps(scene,1500))
    const other={...scene.layers.find(l=>l.id==='floor')!,id:'other'}
    expect(surfaceInkStamps({...scene,layers:[...scene.layers,other]},other,1800)).toEqual([])
  })
  it('replays fade, reset and erasure at their own times, including retimed steps',()=>{
    let scene=fixture()
    scene=makeSurfaceInkCommand(scene,'floor',{kind:'configure',patch:{fadeMs:1000}}).execute(scene)
    expect(stamps(scene,600)[0].alpha).toBeCloseTo(.4)
    expect(stamps(scene,1100)).toHaveLength(1)
    scene=makeSurfaceInkCommand(scene,'floor',{kind:'configure',patch:{fadeMs:0}}).execute(scene)
    const before=stamps(scene,500)
    scene=makeSurfaceInkCommand(scene,'floor',{kind:'reset',timeMs:1000}).execute(scene)
    expect(stamps(scene,999)).toEqual(before);expect(stamps(scene,1000)).toEqual([])
    expect(stamps(scene,1100)).toHaveLength(1)
    const last=stamps(scene,1200)[0]
    scene=makeSurfaceInkCommand(scene,'floor',{kind:'erase',timeMs:1200,footId:last.footId,stepId:last.stepId}).execute(scene)
    expect(stamps(scene,1199)).toHaveLength(1);expect(stamps(scene,1200)).toEqual([])
    const retimed={...scene,layers:scene.layers.map(l=>l.footContact2d?{...l,footContact2d:{...l.footContact2d,plants:l.footContact2d.plants.map(p=>p.id===last.stepId?{...p,plantMs:1300,releaseMs:1800}:p)}}:l)}
    expect(stamps(retimed,1400)).toHaveLength(1)
  })
  it('preserves source through Undo, portable parse, clone and support removal',()=>{
    const scene=fixture(),command=makeSurfaceInkCommand(scene,'floor',{kind:'reset',timeMs:1000}),next=command.execute(scene)
    expect(command.undo(next).layers).toBe(scene.layers)
    expect(stamps(parseSceneJson(JSON.stringify(next)),1200)).toEqual(stamps(next,1200))
    const first=stamps(scene,200)[0],erased=makeSurfaceInkCommand(scene,'floor',{kind:'erase',timeMs:200,footId:first.footId,stepId:first.stepId}).execute(scene)
    expect(remapCloneLayerReferences(erased.layers.find(l=>l.id==='floor')!,{foot:'foot2'}).surfaceInk2d!.erasures[0].footId).toBe('foot2')
    const removed=makeFootContactCommand(scene,'floor',{kind:'surface'},0,evaluateSceneFrame(scene,0)).execute(scene)
    expect(removed.layers.find(l=>l.id==='floor')!.surfaceInk2d).toBeUndefined();expect(()=>assertSceneSurfaceInk(removed)).not.toThrow()
  })
  it('rejects malformed coverage and unsupported live deforming receivers',()=>{
    const scene=fixture()
    expect(()=>makeSurfaceInkCommand(scene,'floor',{kind:'configure',patch:{strength:NaN}})).toThrow()
    expect(()=>makeSurfaceInkCommand(scene,'floor',{kind:'reset',timeMs:-1})).toThrow()
    const floor=scene.layers.find(l=>l.id==='floor')!
    expect(()=>assertSceneSurfaceInk({...scene,layers:[{...floor,contactSurface2d:undefined}]})).toThrow(/planar/)
    expect(()=>assertSceneSurfaceInk({...scene,layers:[{...floor,instanceOf:'copy'}]})).toThrow()
    expect(newSurfaceInk2D().resetTimesMs).toEqual([])
  })
})
