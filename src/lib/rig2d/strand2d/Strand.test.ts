import { describe,it,expect } from 'vitest'
import { strandFixture } from './fixture'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { makeStrandCommand } from './commands'
import { assertSceneStrands } from './validation'
import { avoidStrandCircles,segmentClearance } from './collision'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { remapCloneLayerReferences } from '../../clone/CloneReferenceRemapper'
import { makeDeleteLayersCmd } from '../../editor/commands-layer'
import { contactFixture } from '../contact2d/__tests__/contactFixture'
import { makeFootContactCommand } from '../contact2d'
import { readJoint } from '../pose'
import { newRectLayer } from '../../defaults'
import { StructuredGridMesh2DGenerator } from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { bindMeshSkin,autoWeightSkin,replaceSkinVertices } from '../../mesh2d/skin2d'
import { materializeRenderScene } from '../../render/materializeOverrides'
import type { ChronoScene,Track } from '../../types'

const config=(scene:ChronoScene,patch:Parameters<typeof makeStrandCommand>[2]&{kind:'configure'})=>makeStrandCommand(scene,'hairRoot',patch,evaluateSceneFrame(scene,0).overrides).execute(scene)
const rotation=(scene:ChronoScene,time:number,id='hairRoot')=>readJoint(scene.layers.find(l=>l.id===id)!,evaluateSceneFrame(scene,time).overrides).angle

describe('automatic bone and skin spring strands',()=>{
  it('pins the root, preserves segment lengths and gives identical random-seek poses',()=>{
    const scene=strandFixture(),source=JSON.stringify(scene)
    const frame=evaluateSceneFrame(scene,500);expect(frame.strandIssues).toEqual([])
    const points=frame.strandPoses![0].points;expect(points[0]).toEqual({x:180,y:40});expect(points.at(-1)!.x).toBeGreaterThan(190)
    points.slice(1).forEach((p,i)=>expect(Math.hypot(p.x-points[i].x,p.y-points[i].y)).toBeCloseTo(30,9))
    const saved=evaluateSceneFrame(scene,1700).strandPoses
    for(const t of [50,8000,300,6000,0])expect(evaluateSceneFrame(scene,t).strandIssues).toEqual([])
    expect(evaluateSceneFrame(scene,1700).strandPoses).toEqual(saved);expect(JSON.stringify(scene)).toBe(source)
  })
  it('responds to authored root motion and damps after the wind stops',()=>{
    let scene=strandFixture();scene=config(scene,{kind:'configure',patch:{wind:{...scene.layers[1].strand2d!.wind,gust:0,endMs:1000}}})
    expect(Math.abs(rotation(scene,900))).toBeGreaterThan(5)
    expect(Math.abs(rotation(scene,6000))).toBeLessThan(.001)
    const track:Track={target:'layers.head.transform.rotationDeg',keyframes:[{id:'a',timeMs:100,value:0,easing:{type:'linear'}},{id:'b',timeMs:500,value:60,easing:{type:'linear'}}]}
    scene={...scene,timelines:[{id:'headTurn',autoplay:false,loop:false,durationMs:6000,tracks:[track]}]}
    const frame=evaluateSceneFrame(scene,300);expect(frame.strandIssues).toEqual([])
    expect(frame.strandPoses![0].points[0]).toEqual({x:180,y:40})
    expect(Math.abs(rotation(scene,300,'hairEnd')-rotation(scene,300))).toBeGreaterThan(1)
  })
  it('projects full segments outside circles and reports infeasible pinned roots',()=>{
    const circles=[{center:{x:15,y:0},radius:5}],angle=avoidStrandCircles({x:0,y:0},30,0,0,Math.PI/2,circles)!
    expect(Math.abs(angle)).toBeGreaterThan(.3);expect(segmentClearance({x:0,y:0},angle,30,circles[0])).toBeGreaterThanOrEqual(-1e-6)
    expect(avoidStrandCircles({x:15,y:0},30,0,0,Math.PI,circles)).toBeNull()
    let scene=strandFixture();scene=config(scene,{kind:'configure',patch:{colliders:[{layerId:'head',center:{x:0,y:0},radiusPx:20}]}})
    const frame=evaluateSceneFrame(scene,500);expect(frame.strandIssues![0].message).toMatch(/no feasible/);expect(frame.strandPoses).toEqual([])
  })
  it('keeps old contact/IK/link evaluation unchanged alongside a strand',()=>{
    let contact=contactFixture();contact=makeFootContactCommand(contact,'foot',{kind:'plant',surfaceId:'floor',holdMs:800,approachMs:0,departMs:0,snapDistancePx:100},100,evaluateSceneFrame(contact,100)).execute(contact)
    const hair=strandFixture(),scene={...contact,layers:[...contact.layers,...hair.layers]},input=new Map([['layers.hip.transform.rotationDeg',20]])
    const before=evaluateSceneFrame(contact,500,{baseOverrides:input}),after=evaluateSceneFrame(scene,500,{baseOverrides:input})
    expect(after.strandIssues).toEqual([])
    for(const layer of contact.layers)expect(readJoint(layer,after.overrides)).toEqual(readJoint(layer,before.overrides))
    expect(after.footContacts).toEqual(before.footContacts)
  })
  it('deforms an existing weighted mesh while preserving its UV and topology',()=>{
    const source=strandFixture(),base=newRectLayer(),mesh={...base,id:'hairMesh',type:'mesh2d' as const,transform:{...base.transform,x:175,y:40,anchorX:0,anchorY:0},mesh2d:new StructuredGridMesh2DGenerator().generate({width:12,height:90,columns:1,rows:9})}
    const weighted=autoWeightSkin(bindMeshSkin(mesh,[...source.layers,mesh],['head','hairRoot','hairMid','hairEnd']))
    const skinned=replaceSkinVertices(weighted,weighted.mesh2d!.skin!.vertices.slice(0,2).map(v=>({...v,influences:[{boneId:'head',weight:1}]})))
    const scene={...source,layers:[...source.layers,skinned]},frame=materializeRenderScene(scene,evaluateSceneFrame(scene,500).overrides),actual=frame.layers.at(-1)!.mesh2d!
    expect(actual.geometry.positions).not.toEqual(mesh.mesh2d.geometry.positions)
    expect(actual.geometry.positions.slice(0,4)).toEqual(mesh.mesh2d.geometry.positions.slice(0,4))
    expect(actual.geometry.uvs).toBe(skinned.mesh2d!.geometry.uvs);expect(actual.geometry.topology).toBe(skinned.mesh2d!.geometry.topology)
  })
  it('uses the shared parent metric and refuses tilted drivers or reflected scale',()=>{
    const source=strandFixture(),group={...newRectLayer(),id:'parent',type:'group' as const,transform:{x:10,y:20,anchorX:0,anchorY:0,rotationDeg:0,scaleX:2,scaleY:2}}
    const scene={...source,layers:[group,...source.layers.map(l=>({...l,parentId:group.id}))]},frame=evaluateSceneFrame(scene,500)
    expect(frame.strandIssues).toEqual([])
    const points=frame.strandPoses![0].points;expect(points[0]).toEqual({x:370,y:100})
    points.slice(1).forEach((p,i)=>expect(Math.hypot(p.x-points[i].x,p.y-points[i].y)).toBeCloseTo(60,9))
    const reflected={...scene,layers:scene.layers.map(l=>l.id==='parent'?{...l,transform:{...l.transform,scaleX:-2}}:l)}
    expect(evaluateSceneFrame(reflected,500).strandIssues![0].message).toMatch(/positive uniform/)
    const tilted={...source,layers:source.layers.map(l=>l.id==='head'?{...l,depth25d:{z:0,tiltXDeg:10}}:l)}
    expect(evaluateSceneFrame(tilted,500).strandIssues![0].message).toMatch(/untilted/)
  })
  it('roundtrips source and native Undo/clone/delete while rejecting incompatible controllers',()=>{
    const scene=strandFixture(),command=makeStrandCommand(scene,'hairRoot',{kind:'configure',patch:{dampingRatio:1}},evaluateSceneFrame(scene,0).overrides),next=command.execute(scene)
    expect(command.undo(next).layers).toBe(scene.layers)
    expect(evaluateSceneFrame(parseSceneJson(JSON.stringify(next)),900).strandPoses).toEqual(evaluateSceneFrame(next,900).strandPoses)
    expect(remapCloneLayerReferences(scene.layers[1],{hairRoot:'r2',hairMid:'m2'}).strand2d!.nodes.slice(0,2)).toEqual(['r2','m2'])
    expect(makeDeleteLayersCmd(['hairMid']).execute(scene).layers.find(l=>l.id==='hairRoot')!.strand2d).toBeUndefined()
    expect(()=>makeStrandCommand(scene,'hairRoot',{kind:'configure',patch:{frequencyHz:0}},new Map())).toThrow()
    const bad={...scene,layers:scene.layers.map(l=>l.id==='hairRoot'?{...l,parentId:'hairMid'}:l)};expect(()=>assertSceneStrands(bad)).toThrow()
    const live=evaluateSceneFrame(scene,300,{baseOverrides:new Map([['layers.head.transform.x',50]])});expect(live.strandIssues![0].message).toMatch(/authored history/)
  })
})
