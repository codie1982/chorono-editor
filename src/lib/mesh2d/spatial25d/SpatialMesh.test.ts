import { describe,it,expect } from 'vitest'
import { SpatialMesh } from './SpatialMesh'
import { spatialMeshFixture } from './fixture'
import { makeMeshDepthCommand,makeMeshDepthKeyCommand } from './commands'
import { assertSceneSpatialMeshes } from './validation'
import { spatialFrame } from '../../render/depth25d/SpatialFrameAdapter'
import { projectSpatialVertices,pickSpatialMesh } from './projection'
import { resolveLayerWorldBounds } from '../../geometry/resolveLayerWorldBounds'
import { hitTestLayersAt } from '../../renderer'
import { prepareAddModifier,makeSetModifierSettingsCmd,makeTransformMeshGeometryCmd } from '../../editor/modifiers/commands'
import { modifierStackService } from '../../modifiers'
import { meshEditStageId } from '../../editor/modifiers/meshEditStageId'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { materializeRenderScene } from '../../render/materializeOverrides'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { cloneSingleLayer } from '../../clone/CloneSingleLayer'
import { assertDepth25DEditView,depth25DInspectionScene } from '../../depth25d/authoringView'
import { isLayerTimelineProperty } from '../../timeline/authoring/timelinePropertyScope'
import type { ChronoScene } from '../../types'
import { strandFixture } from '../../rig2d/strand2d/fixture'
import { bindMeshSkin,autoWeightSkin } from '../skin2d'
import { newRectLayer } from '../../defaults'
import { StructuredGridMesh2DGenerator } from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { newDepth25DCamera } from '../../depth25d/camera'
const surface=(s:ChronoScene)=>s.layers.find(l=>l.id==='surface')!
const bindOp=(scene:ChronoScene,type:string,settings:Record<string,unknown>)=>{const plan=prepareAddModifier(scene,'surface',type,undefined,settings);return plan.command.execute(scene)}

describe('explicit fixed-topology XYZ surface',()=>{
  it('preserves XY/UV/topology at zero and computes circular bend / axial twist analytically',()=>{
    const scene=spatialMeshFixture(),mesh=surface(scene).mesh2d!,snapshot=JSON.stringify(mesh),op={version:1 as const,id:'bend',kind:'bend' as const,axis:'y' as const,originX:0,originY:0,lengthPx:100,angleDeg:90}
    expect(new SpatialMesh(mesh).point(3)).toEqual({x:100,y:100,z:0})
    const bent=new SpatialMesh({...mesh,spatialOperations:[op]}).point(3)
    expect(bent.x).toBe(100);expect(bent.y).toBeCloseTo(200/Math.PI,9);expect(bent.z).toBeCloseTo(200/Math.PI,9)
    const twist=new SpatialMesh({...mesh,spatialOperations:[{...op,kind:'twist'}]}).point(3)
    expect(twist.x).toBeCloseTo(0,9);expect(twist.y).toBe(100);expect(twist.z).toBeCloseTo(-100,9)
    expect(new SpatialMesh({...mesh,spatial:{...mesh.spatial!,envelope:0},spatialOperations:[op]}).point(3)).toEqual({x:100,y:100,z:0})
    expect(new SpatialMesh({...mesh,spatialOperations:[{...op,angleDeg:1e-9}]}).point(3).y).toBeCloseTo(100,10)
    expect(JSON.stringify(mesh)).toBe(snapshot)
  })
  it('uses general modifiers and retains a planar edit before the spatial suffix without duplicate recipes',()=>{
    let scene=bindOp(spatialMeshFixture(),'meshSpatialBend',{angleDeg:90})
    expect(surface(scene).mesh2d!.spatialOperations).toHaveLength(1)
    const stage=meshEditStageId(surface(scene)),id=surface(scene).mesh2d!.geometry.topology.vertexIds[0]
    scene=makeTransformMeshGeometryCmd(scene,'surface',stage,{x:3,y:0,rotation:0,scaleX:1,scaleY:1,pivotX:0,pivotY:0},[id]).execute(scene)
    expect(surface(scene).modifierStack!.modifiers.map(m=>m.type)).toEqual(['meshTransform','meshSpatialBend'])
    expect(surface(scene).mesh2d!.spatialOperations).toHaveLength(1)
    expect(surface(scene).mesh2d!.geometry.positions[0]).toBe(3)
    expect(()=>modifierStackService.bake(surface(scene))).toThrow(/deferred/)
    const last=surface(scene).modifierStack!.modifiers.at(-1)!
    expect(()=>makeSetModifierSettingsCmd(scene,'surface',last.id,{lengthPx:0})).toThrow()
  })
  it('projects and picks the actual deformed triangles outside the old card boundary',()=>{
    let scene=spatialMeshFixture(),layer=surface(scene),ids=layer.mesh2d!.geometry.topology.vertexIds
    scene=makeMeshDepthCommand(scene,layer.id,{kind:'setZ',vertexIds:[ids[1],ids[3]],z:-500},'perspective').execute(scene);layer=surface(scene)
    const frame=spatialFrame(scene,new Map())!,points=projectSpatialVertices(frame,layer),bounds=resolveLayerWorldBounds(layer,scene)!
    expect(points[3]!.x).toBeCloseTo(500,8);expect(points[3]!.y).toBeCloseTo(350,8)
    expect(bounds.x+bounds.width).toBeCloseTo(500,8)
    expect(pickSpatialMesh(frame,layer,{x:420,y:250})!.depth).toBeCloseTo(595.238095238,7)
    expect(hitTestLayersAt(scene,0,420,250)).toContain(layer.id)
    expect(hitTestLayersAt(depth25DInspectionScene(scene,'flat2d'),0,420,250)).not.toContain(layer.id)
    const clipped=makeMeshDepthCommand(scene,layer.id,{kind:'setZ',vertexIds:[ids[0]],z:-1100},'perspective').execute(scene)
    expect(Object.values(resolveLayerWorldBounds(surface(clipped),clipped)!).every(Number.isFinite)).toBe(true)
  })
  it('keys bound vertices and envelopes with existing Timeline identity and blocks metadata/flat edits',()=>{
    let scene=spatialMeshFixture(),ids=surface(scene).mesh2d!.geometry.topology.vertexIds
    for(const [time,z] of [[0,-200],[1000,200]])scene=makeMeshDepthKeyCommand(scene,'surface',{kind:'setZ',vertexIds:[ids[3]],z},'perspective','motion',time).execute(scene)
    expect(scene.timelines[0].tracks).toHaveLength(1)
    const posed=materializeRenderScene(scene,evaluateSceneFrame(scene,500).overrides)
    expect(surface(posed).mesh2d!.spatial!.z[3]).toBe(0)
    expect(()=>makeMeshDepthCommand(scene,'surface',{kind:'setZ',vertexIds:[ids[3]],z:10},'perspective')).toThrow(/animated/)
    expect(()=>makeMeshDepthCommand(scene,'surface',{kind:'clear'},'perspective')).toThrow(/keys/)
    expect(()=>makeMeshDepthKeyCommand(scene,'surface',{kind:'envelope',field:'envelope',value:.5},'flat2d','motion',0)).toThrow(/Perspective/)
    expect(isLayerTimelineProperty(surface(scene),'mesh2d.spatial.vertexIds.0')).toBe(false)
    expect(()=>assertDepth25DEditView(spatialMeshFixture(),scene,'flat2d')).toThrow(/read-only/)
  })
  it('preserves independent output/view, portable data, clone and exact native Undo',()=>{
    const source=spatialMeshFixture(),ids=surface(source).mesh2d!.geometry.topology.vertexIds,command=makeMeshDepthCommand(source,'surface',{kind:'setZ',vertexIds:[ids[0]],z:80},'perspective'),next=command.execute(source)
    expect(command.undo(next).layers).toBe(source.layers)
    const reopened=parseSceneJson(JSON.stringify(next));expect(surface(reopened).mesh2d!.spatial).toEqual(surface(next).mesh2d!.spatial)
    expect(cloneSingleLayer(surface(next),{mode:'copy'}).clonedLayer.mesh2d!.spatial).toEqual(surface(next).mesh2d!.spatial)
    expect(()=>cloneSingleLayer(surface(next),{mode:'instance'})).toThrow(/Copy/)
    const off={...next,composition:{...next.composition,depth25d:{...next.composition.depth25d!,enabled:false}}}
    expect(resolveLayerWorldBounds(surface(off),off)).toEqual({x:250,y:150,width:100,height:100})
    expect(depth25DInspectionScene(off,'perspective').composition.depth25d!.enabled).toBe(true)
    expect(off.composition.depth25d.enabled).toBe(false)
  })
  it('rejects stale ID binding, nonfinite attributes and unsupported planar contact coupling',()=>{
    const scene=spatialMeshFixture(),layer=surface(scene),mesh=layer.mesh2d!
    for(const patch of [{z:[0,0,0,NaN]},{vertexIds:[...mesh.spatial!.vertexIds].reverse()},{topologyHash:'stale'}])expect(()=>assertSceneSpatialMeshes({...scene,layers:[{...layer,mesh2d:{...mesh,spatial:{...mesh.spatial!,...patch}}}]})).toThrow()
    expect(()=>assertSceneSpatialMeshes({...scene,layers:[{...layer,contactSurface2d:{version:1,kind:'segment',a:{x:0,y:0},b:{x:100,y:0}}}]})).toThrow(/Planar/)
    expect(()=>makeMeshDepthCommand(scene,'surface',{kind:'envelope',field:'envelope',value:.5},'flat2d')).toThrow(/Perspective/)
  })
  it('composes automatic bone skin with XYZ after skin while retaining immutable source UV/topology',()=>{
    const hair=strandFixture(),base=newRectLayer(),mesh={...base,id:'surface',type:'mesh2d' as const,transform:{...base.transform,x:175,y:40,anchorX:0,anchorY:0},mesh2d:new StructuredGridMesh2DGenerator().generate({width:12,height:90,columns:1,rows:9})}
    const skin=autoWeightSkin(bindMeshSkin(mesh,[...hair.layers,mesh],['head','hairRoot','hairMid','hairEnd']))
    let scene:ChronoScene={...hair,composition:{...hair.composition,depth25d:{schemaVersion:2,enabled:true,cameraId:'camera'}},layers:[...hair.layers,{...newDepth25DCamera(),id:'camera'},skin]}
    scene=makeMeshDepthCommand(scene,'surface',{kind:'bind'},'perspective').execute(scene)
    scene=bindOp(scene,'meshSpatialBend',{axis:'y',lengthPx:90,angleDeg:40})
    const source=JSON.stringify(surface(scene).mesh2d),values=evaluateSceneFrame(scene,500)
    expect(values.strandIssues).toEqual([])
    const posed=materializeRenderScene(scene,values.overrides),actual=surface(posed).mesh2d!,xyz=new SpatialMesh(actual).point(19)
    expect(actual.geometry.positions).not.toEqual(skin.mesh2d!.geometry.positions)
    expect(Math.abs(xyz.z)).toBeGreaterThan(1)
    expect(actual.geometry.uvs).toEqual(skin.mesh2d!.geometry.uvs)
    expect(actual.geometry.topology).toEqual(skin.mesh2d!.geometry.topology)
    expect(JSON.stringify(surface(scene).mesh2d)).toBe(source)
  })
  it('promotes a legacy optical camera without changing identity framing and guards flat source drivers',()=>{
    const original=spatialMeshFixture(),legacy:ChronoScene={...original,composition:{...original.composition,depth25d:{...original.composition.depth25d!,schemaVersion:1}},layers:original.layers.map(l=>l.mesh2d?{...l,mesh2d:{...l.mesh2d,spatial:undefined}}:l)}
    const command=makeMeshDepthCommand(legacy,'surface',{kind:'bind'},'perspective'),next=command.execute(legacy)
    expect(next.composition.depth25d!.schemaVersion).toBe(2)
    expect(command.undo(next).composition).toBe(legacy.composition)
    expect(projectSpatialVertices(spatialFrame(next,new Map())!,surface(next))[3]).toEqual({x:350,y:250,z:1000})
    const driven={...next,layers:next.layers.map(l=>l.id==='surface'?{...l,paramBindings:{'mesh2d.spatial.envelope':'wind'}}:l)}
    expect(()=>assertDepth25DEditView(next,driven,'flat2d')).toThrow(/Perspective/)
    expect(()=>makeMeshDepthCommand(driven,'surface',{kind:'clear'},'perspective')).toThrow(/drivers/)
  })
})
