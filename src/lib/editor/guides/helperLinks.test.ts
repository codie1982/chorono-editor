import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { makeEditViewportHelperCmd, type ViewportHelperEdit } from './measurementCommands'
import type { ChronoScene } from '../../types'
import type { ViewportHelper } from '../../geometry/guides/ViewportMeasurement'
import { editHelperSelection } from './helperSelectionCommands'

const p = (x:number,y=0)=>({x,y})
/** Two boxes separated by 600 pixels and two identical unbound Points. */
function sceneWithReferences() {
  const scene=emptyScene()
  scene.editorGuides={version:1,guides:[],helpers:[
    {id:'a',kind:'box',points:[p(0),p(100,100)]},
    {id:'b',kind:'box',points:[p(700),p(800,100)]},
    {id:'gap',kind:'distance',points:[p(100,50),p(700,50)]},
    {id:'plain',kind:'point',points:[p(50,50)]},
    {id:'follower',kind:'point',points:[p(50,50)]},
    {id:'ring',kind:'circle',points:[p(0),p(10)]},
    {id:'origin',kind:'point',points:[p(20)]},
    {id:'u',kind:'guideLine',points:[p(0),p(10,10)]},
    {id:'v',kind:'guideLine',points:[p(0,10),p(10)]},
    {id:'field',kind:'wind',points:[p(0),p(10)],physics:{magnitude:1}},
  ]}
  return scene
}
const edit=(scene:ChronoScene,op:ViewportHelperEdit)=>makeEditViewportHelperCmd(scene,op).execute(scene)
const row=(scene:ChronoScene,id:string)=>scene.editorGuides!.helpers!.find(v=>v.id===id)!
const update=(scene:ChronoScene,id:string,patch:Partial<ViewportHelper>)=>edit(scene,{kind:'update',id,patch})
const copy=(scene:ChronoScene,ids:string[])=>{
  let n=0
  return editHelperSelection(scene,new Set(ids),{kind:'copy',offset:p(100,100)},()=> 'copy'+(++n)).command!.execute(scene)
}

it('E5 edits a measured 600px gap to 200px and moves only the named second box in one undoable edit',()=>{
  const scene=edit(sceneWithReferences(),{kind:'link',id:'gap',link:{kind:'measurement',source:'a',other:'b'}})
  const cmd=makeEditViewportHelperCmd(scene,{kind:'setGap',id:'gap',lengthPx:200})
  const result=cmd.execute(scene)
  expect(row(result,'gap').points).toEqual([p(100,50),p(300,50)])
  expect(row(result,'a')).toEqual(row(scene,'a'))
  expect(row(result,'b').points).toEqual([p(300),p(400,100)])
  expect(cmd.undo(result)).toEqual(scene)
  const loaded=parseSceneJson(JSON.stringify(result),true)
  expect(loaded.editorGuides).toEqual(result.editorGuides)
  const locked=update(loaded,'b',{locked:true})
  expect(()=>edit(locked,{kind:'setGap',id:'gap',lengthPx:80})).toThrow(/second box/)
  const bound=edit(loaded,{kind:'link',id:'b',link:{kind:'gap',source:'a',gapPx:20,side:'right'}})
  expect(()=>edit(bound,{kind:'setGap',id:'gap',lengthPx:40})).toThrow(/second box/)
  const moved=update(bound,'a',{points:[p(10),p(110,100)]})
  expect(row(moved,'gap').points).toEqual([p(110,50),p(130,50)])
})

it('E5 only the directed Snap & Link follower moves, including on hidden sources, and unlink freezes the last value',()=>{
  const scene=edit(sceneWithReferences(),{kind:'link',id:'follower',link:{kind:'center',source:'a'}})
  const next=update(scene,'a',{points:[p(30),p(130,100)],hidden:true})
  expect(row(next,'plain').points).toEqual([p(50,50)])
  expect(row(next,'follower').points).toEqual([p(80,50)])
  const loaded=parseSceneJson(JSON.stringify(next),true)
  const snapshot=structuredClone(loaded)
  expect(()=>edit(loaded,{kind:'remove',id:'a'})).toThrow()
  expect(()=>edit(loaded,{kind:'link',id:'a',link:{kind:'center',source:'follower'}})).toThrow(/cycle/)
  expect(()=>edit(loaded,{kind:'link',id:'follower',link:{kind:'point',source:'b'}})).toThrow(/existing/)
  expect(()=>edit(loaded,{kind:'link',id:'b',link:{kind:'point',source:'real-layer-id'}})).toThrow(/unsupported/)
  expect(()=>edit(loaded,{kind:'link',id:'field',link:{kind:'point',source:'a'}})).toThrow(/Physics/)
  expect(()=>update(loaded,'follower',{points:[p(111)]})).toThrow(/Unlink/)
  expect(loaded).toEqual(snapshot)
  const frozen=edit(loaded,{kind:'unlink',id:'follower'})
  expect(row(edit(frozen,{kind:'remove',id:'a'}),'follower').points).toEqual([p(80,50)])
})

it.each([0,1] as const)('retains tangent branch %i and rejects a disappearing contact without moving a reference',branch=>{
  const scene=edit(sceneWithReferences(),{kind:'link',id:'follower',link:{kind:'tangent',source:'ring',other:'origin',branch}})
  const contact=row(scene,'follower').points[0]
  expect(contact.x).toBeCloseTo(5)
  expect(contact.y).toBeCloseTo(Math.sqrt(75)*(branch===0?-1:1))
  expect(()=>update(scene,'origin',{points:[p(5)]})).toThrow(/unavailable/)
  expect(row(scene,'origin').points).toEqual([p(20)])
  const next=update(scene,'origin',{points:[p(25)]})
  expect(row(next,'follower').points[0].x).toBeCloseTo(4)
})
it('rejects ambiguous intersections and remaps only internal helper dependencies on copy',()=>{
  const scene=edit(sceneWithReferences(),{kind:'link',id:'follower',link:{kind:'intersection',source:'u',other:'v'}})
  expect(row(scene,'follower').points).toEqual([p(5,5)])
  expect(()=>update(scene,'v',{points:[p(0,20),p(10,30)]})).toThrow(/unique/)
  const copies=copy(scene,['follower','u','v'])
  expect(row(copies,'copy1').link).toEqual({kind:'intersection',source:'copy2',other:'copy3'})
  expect(row(copies,'copy1').points).toEqual([p(105,105)])
  expect(row(copy(scene,['follower']),'copy1').link).toBeUndefined()
})
it('treats a length lock independently of object lock',()=>{
  const scene=update(sceneWithReferences(),'gap',{lengthLocked:true})
  expect(()=>update(scene,'gap',{points:[p(0),p(200)]})).toThrow(/length lock/)
  const moved=update(scene,'gap',{points:[p(1),p(1,600)]})
  expect(row(moved,'gap').points).toEqual([p(1),p(1,600)])
  expect(row(update(moved,'gap',{lengthLocked:false}),'gap').lengthLocked).toBe(false)
})
