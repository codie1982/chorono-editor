import { describe,expect,it } from 'vitest'
import { emptyScene,newRectLayer } from '../defaults'
import type { ChronoScene,Layer } from '../types'
import { newDepth25DCamera } from './camera'
import { SpatialFrame } from './SpatialFrame'
import { spatialFrame } from '../render/depth25d/SpatialFrameAdapter'
import { makeConfigureDepth25DCmd } from '../editor/depth25d/Depth25DActions'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { resolveLayerWorldBounds } from '../geometry/resolveLayerWorldBounds'
import { hitTestLayersAt } from '../renderer'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { depth25DInspectionScene,assertDepth25DEditView } from './authoringView'
import { translatePerspectiveTargets,preparePerspectiveMoveTargets } from '../canvas/math/perspectiveMove'
import { spatialCards } from '../render/depth25d/SpatialCards'
import { cloneSingleLayer } from '../clone/CloneSingleLayer'
import { assertDepth25DScene } from './validation'

function fixture():ChronoScene {
  const base=emptyScene(),card={...newRectLayer(),id:'card',size:{width:200,height:100},depth25d:{z:0,tiltYDeg:45},
    transform:{x:300,y:200,anchorX:100,anchorY:50,scaleX:1,scaleY:1,rotationDeg:0}}
  return {...base,composition:{...base.composition,width:800,height:500,depth25d:{schemaVersion:2,enabled:true,cameraId:'camera'}},
    layers:[{...newDepth25DCamera(),id:'camera'},card],timelines:[{id:'motion',durationMs:1000,tracks:[],loop:false,autoplay:false}]}
}
function math(scene=fixture(),overrides=new Map<string,number>()){return new SpatialFrame(scene,overrides,l=>l.transform)}

describe('spatial 2.5D cards',()=>{
  it('preserves v1 framing exactly when upgrading parallel cards to v2',()=>{
    const scene=fixture(),card=scene.layers[1];card.depth25d={z:700}
    const legacy={...scene,composition:{...scene.composition,depth25d:{...scene.composition.depth25d!,schemaVersion:1 as const}}}
    const a=resolveLayerWorldBounds(card,scene)!,b=resolveLayerWorldBounds(card,legacy)!
    for(const field of ['x','y','width','height'] as const)expect(a[field]).toBeCloseTo(b[field],9)
    expect(()=>makeConfigureDepth25DCmd(scene,{tiltXDeg:5})).toThrow(/Choose/)
  })
  it('projects a tilted card using homogeneous division and inverts the same plane',()=>{
    const scene=fixture(),frame=math(scene),card=scene.layers[1]
    const left=frame.project(card,{x:0,y:50})!,right=frame.project(card,{x:200,y:50})!
    expect(left.x).toBeCloseTo(400-100/Math.sqrt(2)*1000/(1000+100/Math.sqrt(2)),8)
    expect(right.x).toBeCloseTo(400+100/Math.sqrt(2)*1000/(1000-100/Math.sqrt(2)),8)
    for(const p of [{x:0,y:0},{x:200,y:100},{x:73,y:41}]){
      const projected=frame.project(card,p)!,inverse=frame.unproject(card,projected)!
      expect(inverse.x).toBeCloseTo(p.x,8);expect(inverse.y).toBeCloseTo(p.y,8)
    }
    expect(resolveLayerWorldBounds(card,scene)!.width).toBeCloseTo(right.x-left.x,8)
    expect(hitTestLayersAt(scene,0,400,250)).toContain(card.id)
    expect(hitTestLayersAt(scene,0,490,250)).not.toContain(card.id)
  })
  it('keeps legacy camera group TRS non-optical and translates/rotates the explicit optical pose',()=>{
    const scene=fixture(),card=scene.layers[1],frame=math(scene),center={x:100,y:50}
    scene.layers[0].transform.x=8000;scene.layers[0].transform.rotationDeg=90
    expect(math(scene).project(card,center)).toEqual(frame.project(card,center))
    const offset=math(scene,new Map([['layers.camera.camera25d.positionX',100]]))
    expect(offset.project(card,center)!.x).toBeCloseTo(300)
    const roll=math(scene,new Map([['layers.camera.camera25d.rotationZDeg',90]]))
    const p=roll.project(card,{x:100,y:0})!
    expect(p.x).toBeCloseTo(350);expect(p.y).toBeCloseTo(250)
  })
  it('clips crossing polygons before division and rejects behind/edge-on hits',()=>{
    const scene=fixture(),card=scene.layers[1];card.depth25d={z:-1000,tiltYDeg:45}
    const frame=math(scene),bounds=frame.bounds(card,[{x:0,y:0},{x:200,y:0},{x:200,y:100},{x:0,y:100}])!
    expect(bounds).not.toBeNull();expect(Object.values(bounds).every(Number.isFinite)).toBe(true)
    expect(frame.project(card,{x:200,y:50})).toBeNull()
    card.depth25d={z:0,tiltYDeg:90}
    expect(math(scene).unproject(card,{x:400,y:250})).toBeNull()
  })
  it('moves exactly on a rotated/nonuniform parent plane without persisting projected scale',()=>{
    const scene=fixture(),card=scene.layers[1],group:Layer={...newRectLayer(),id:'parent',type:'group',depth25d:{z:150,tiltXDeg:17,tiltYDeg:-20},
      transform:{x:30,y:10,anchorX:0,anchorY:0,rotationDeg:13,scaleX:1.3,scaleY:.7}}
    card.parentId=group.id;scene.layers.push(group)
    const prepared=preparePerspectiveMoveTargets(scene,[card.id],0);if(!prepared.ok)throw new Error(prepared.reason)
    const before=spatialFrame(scene,new Map())!.project(card,{x:100,y:50})!
    const transform=translatePerspectiveTargets(prepared.targets,{x:40,y:25}).get(card.id)!
    const moved={...scene,layers:scene.layers.map(l=>l.id===card.id?{...l,transform}:l)}
    const after=spatialFrame(moved,new Map())!.project(moved.layers[1],{x:100,y:50})!
    expect(after.x-before.x).toBeCloseTo(40,8);expect(after.y-before.y).toBeCloseTo(25,8)
    expect(transform.scaleX).toBe(1);expect(transform.scaleY).toBe(1)
  })
  it('keys every new scalar on absent optional fields, interpolates and round-trips source',()=>{
    let scene=fixture();scene.layers[1].depth25d={z:0}
    const options={layerId:'card',tiltXDeg:10,tiltYDeg:20,cameraX:30,cameraY:40,cameraRotationXDeg:5,cameraRotationYDeg:6,cameraRotationZDeg:7}
    const first=makeConfigureDepth25DCmd(scene,{...options,timelineId:'motion',timeMs:0}).execute(scene)
    const command=makeConfigureDepth25DCmd(first,{...options,tiltXDeg:30,cameraX:130,timelineId:'motion',timeMs:1000})
    const second=command.execute(first),frame=evaluateSceneFrame(second,500)
    expect(second.timelines[0].tracks).toHaveLength(7)
    expect(frame.overrides.get('layers.card.depth25d.tiltXDeg')).toBe(20)
    expect(frame.overrides.get('layers.camera.camera25d.positionX')).toBe(80)
    expect(second.layers[1].depth25d?.tiltXDeg).toBe(0)
    expect(parseSceneJson(JSON.stringify(second)).timelines).toEqual(second.timelines)
    expect(command.undo(second)).toBe(first)
    expect(cloneSingleLayer(second.layers[1],{mode:'instance'}).clonedLayer.depth25d).toEqual(second.layers[1].depth25d)
    expect(()=>makeConfigureDepth25DCmd(second,{cameraX:100})).toThrow(/animated/)
  })
  it('separates inspection/output and centrally locks all spatial source/key edits in flat view',()=>{
    const source=fixture(),flat=depth25DInspectionScene(source,'flat2d')
    expect(source.composition.depth25d?.enabled).toBe(true);expect(flat.composition.depth25d?.enabled).toBe(false)
    expect(flat.layers).toBe(source.layers);expect(depth25DInspectionScene(flat,'perspective').composition.depth25d?.enabled).toBe(true)
    const changed=makeConfigureDepth25DCmd(source,{layerId:'card',tiltXDeg:10}).execute(source)
    expect(()=>assertDepth25DEditView(source,changed,'flat2d')).toThrow(/Perspective/)
    expect(()=>assertDepth25DEditView(source,changed,'perspective')).not.toThrow()
    const keyed=makeConfigureDepth25DCmd(source,{cameraX:10,timelineId:'motion',timeMs:0}).execute(source)
    expect(()=>assertDepth25DEditView(source,keyed,'flat2d')).toThrow()
    expect(()=>assertDepth25DEditView(keyed,source,'flat2d')).toThrow()
    expect(()=>assertDepth25DEditView(source,{...source,layers:source.layers.filter(l=>l.id!=='card')},'flat2d')).not.toThrow()
  })
  it('keeps coplanar group isolation and refuses unsupported isolation across independent planes',()=>{
    const scene=fixture(),group={...newRectLayer(),type:'group' as const,id:'group'}
    scene.layers[1].parentId=group.id;scene.layers.push(group)
    expect(spatialCards(scene,new Map(),0).map(c=>c.layer.id)).toEqual(['card'])
    group.opacity=.5
    expect(()=>spatialCards(scene,new Map(),0)).toThrow(/opacity/)
    scene.layers[1].depth25d={z:0};expect(spatialCards(scene,new Map(),0).map(c=>c.layer.id)).toEqual(['group'])
  })
  it('requires versioned spatial source and validates finite values',()=>{
    const scene=fixture();expect(()=>assertDepth25DScene(scene)).not.toThrow()
    scene.composition.depth25d={...scene.composition.depth25d!,schemaVersion:1}
    expect(()=>assertDepth25DScene(scene)).toThrow(/version 2/)
    scene.composition.depth25d={...scene.composition.depth25d!,schemaVersion:2};scene.layers[1].depth25d={z:0,tiltXDeg:NaN}
    expect(()=>assertDepth25DScene(scene)).toThrow(/finite/)
  })
})
