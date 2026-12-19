import {newRectLayer,newParameterWire} from '../../defaults'
import {makeWireRef} from '../../wiring/WireAdmission'
import {makeAddParameterWireCmd} from '../../editor/commands-interactive'
import {describe,it,expect} from 'vitest'
import {emptyScene,newTimeline} from '../../defaults'
import {newStructuredGridMesh2DLayer} from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import {StructuredGridMesh2DGenerator} from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import {prepareAddModifier,makeSetModifierSettingsCmd,makeToggleModifierCmd,makeMoveModifierCmd,prepareDuplicateModifier,makeMeshTopologyCmd} from '../../editor/modifiers/commands'
import {prepareRenderFrame} from '../../render/prepareRenderFrame'
import {prepareSetKey} from '../../timeline/authoring/setKey'
import {assertRasterLayerSupport} from '../../export/raster/assertRasterLayerSupport'
import {defaultRuntimeSceneCompiler} from '../../export/runtime/RuntimeSceneCompiler'
import {parseSceneJson} from '../../format/scene/SceneJsonConverter'
import {modifierParameterChannel,modifierParameterChannels,modifierParameterPath} from '../parameterAnimation'
import {latticeKeys,resetLattice} from '../mesh/LatticeModifier'
import {latticeDelta,latticeBounds} from '../../geometry/mesh2d/modeling/lattice'
import type {ChronoScene} from '../../types'

const layerId='mesh'
/** A regular 400 × 200 grid with testable corner, center and boundary values. */
function grid(columns=2,rows=2):ChronoScene {
  const mesh2d=new StructuredGridMesh2DGenerator().generate({width:400,height:200,columns,rows})
  return {...emptyScene(),layers:[{...newStructuredGridMesh2DLayer(),mesh2d,id:layerId}],timelines:[newTimeline()]}
}
const geometry=(scene:ChronoScene)=>scene.layers[0].mesh2d!.geometry
function add(scene:ChronoScene,type:string) {
  const plan=prepareAddModifier(scene,layerId,type)
  expect(plan.warning).toBeUndefined()
  return {id:plan.modifierId,scene:plan.command.execute(scene)}
}
function key(scene:ChronoScene,target:string,timeMs:number,value:number) {
  const result=prepareSetKey(scene,{timelineId:scene.timelines[0].id,timeMs,layerIds:[layerId],keyset:'selected',
    selectedTargets:new Set([target]),authoredValues:new Map([[target,value]])})
  expect(result.diagnostics).toEqual([])
  return result.command!.execute(scene)
}
describe('FFD lattice',()=>{
  it.each([[2,2],[3,3],[4,4],[5,5],[6,6],[8,3]])('uses %i×%i control counts and uniform translation', (columns,rows)=>{
    const base=grid(),layer=base.layers[0]
    const plan=prepareAddModifier(base,layerId,'meshFFD',undefined,{columns,rows})
    const before=plan.command.execute(base), id=plan.modifierId
    expect(geometry(before)).toEqual(geometry(base))
    expect(modifierParameterChannels(before.layers[0])).toHaveLength(columns*rows*2)
    expect(modifierParameterChannel(before.layers[0],modifierParameterPath(id,'rows'))).toBeNull()
    const offsets=resetLattice(columns,rows)
    for (const name of latticeKeys(columns,rows)) { offsets[name+'X']=12; offsets[name+'Y']=-8 }
    const cmd=makeSetModifierSettingsCmd(before,layer.id,id,offsets), moved=cmd.execute(before)
    geometry(moved).positions.forEach((v,i)=>expect(v).toBeCloseTo(geometry(before).positions[i]+(i%2?-8:12),8))
    expect(geometry(moved).uvs).toEqual(geometry(before).uvs)
    expect(geometry(moved).topology).toEqual(geometry(before).topology)
    expect(defaultRuntimeSceneCompiler.compile(moved).layers[0]).toMatchObject({mesh2d:{geometry:geometry(moved)}})
    expect(cmd.undo(moved)).toBe(before)
  })
  it('rejects invalid dimensions, stale input and folds, with independent bilinear and quadratic center weights',()=>{
    const {scene,id}=add(grid(),'meshFFD')
    for (const patch of [{rows:1},{columns:2.5},{rows:12},{p7_7X:1},{p0_0X:800}])
      expect(()=>makeSetModifierSettingsCmd(scene,layerId,id,patch)).toThrow()
    const zero={...geometry(scene),positions:geometry(scene).positions.map((v,i)=>i%2?0:v)}
    expect(()=>latticeBounds(zero)).toThrow()
    const offsets=[{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:12,y:-8}]
    expect(latticeDelta({columns:2,rows:2,offsets},.5,.5)).toEqual({x:3,y:-2})
    const center=makeSetModifierSettingsCmd(scene,layerId,id,{p1_1X:40}).execute(scene)
    expect(geometry(center).positions[8]).toBe(210)
    expect(()=>makeSetModifierSettingsCmd(center,layerId,id,{columns:6})).toThrow(/Reset/)
    const split=add(grid(),'meshSubdivision'), cage=add(split.scene,'meshFFD')
    expect(()=>makeMoveModifierCmd(cage.scene,layerId,cage.id,-1)).toThrow(/topology/)
  })
  it('captures only selected vertices after Smooth and never mutates a neighboring corner twice',()=>{
    const {scene}=add(grid(),'meshSmooth'),g=geometry(scene)
    const scope={kind:'meshComponents' as const,mode:'point' as const,ids:[g.topology.vertexIds[4]],topologyHash:g.topology.topologyHash}
    const plan=prepareAddModifier(scene,layerId,'meshFFD',scope,{p1_1Y:8})
    const result=geometry(plan.command.execute(scene))
    expect(result.positions[9]).toBeCloseTo(g.positions[9]+2)
    expect(result.positions.slice(0,8)).toEqual(g.positions.slice(0,8))
  })
  it('publishes only active control channels and protects references to wired offsets',()=>{
    const {scene,id}=add(grid(),'meshFFD'), path=modifierParameterPath(id,'p0_0X')
    const control={...newRectLayer(),id:'control'}
    control.transform.x=6
    const input={...scene,layers:[...scene.layers,control]}
    const wire=newParameterWire({source:makeWireRef(input,'control','transform.x'),
      target:makeWireRef(input,layerId,path),expression:'source * 2'})
    const wired=makeAddParameterWireCmd(wire).execute(input)
    expect(geometry(prepareRenderFrame(wired,0).scene).positions[0]).toBe(12)
    expect(()=>makeSetModifierSettingsCmd(wired,layerId,id,{rows:6})).toThrow(/wires/)
    const structural=makeWireRef(input,layerId,modifierParameterPath(id,'columns'))
    expect(()=>makeAddParameterWireCmd({...wire,target:structural}).execute(input)).toThrow(/Wire target/)
  })
  it('E6 Connect 3 → UV Map → FFD, portable keys, resize guard, reordering, disable and undo',()=>{
    const base=grid(1,1)
    const ids=[0,1].map(y=>JSON.stringify(['grid:'+y+':0','grid:'+y+':1']))
    const cut=makeMeshTopologyCmd(base,layerId,'edit',{kind:'connectEdges',ids,topologyHash:geometry(base).topology.topologyHash,
      vertexId:'join',segments:3}).execute(base)
    expect(geometry(cut).topology.vertexIds).toHaveLength(10)
    const map=add(cut,'meshUVMap')
    const uv=makeSetModifierSettingsCmd(map.scene,layerId,map.id,{offsetX:4}).execute(map.scene)
    const {scene,id}=add(uv,'meshFFD'), target='layers.mesh.'+modifierParameterPath(id,'p0_0X')
    const keyed=key(key(scene,target,0,0),target,800,12)
    const loaded=parseSceneJson(JSON.stringify(keyed),true)
    const at=(s:ChronoScene,ms:number)=>geometry(prepareRenderFrame(s,ms).scene)
    expect([800,0,400,800].map(ms=>at(loaded,ms).positions[0])).toEqual([12,0,6,12])
    expect(()=>makeSetModifierSettingsCmd(loaded,layerId,id,{columns:6,rows:6})).toThrow(/animation/)
    const moved=makeMoveModifierCmd(loaded,layerId,id,-1).execute(loaded)
    expect(at(moved,800)).toEqual(at(loaded,800))
    expect(at(moved,800).uvs).toEqual(geometry(uv).uvs)
    const toggle=makeToggleModifierCmd(moved,layerId,id,false), off=toggle.execute(moved)
    expect(at(off,800).positions[0]).toBe(0)
    expect(at(toggle.undo(off),800).positions[0]).toBe(12)
    const copy=prepareDuplicateModifier(moved,layerId,id), duplicate=copy.command.execute(moved)
    expect(duplicate.timelines).toEqual(moved.timelines)
    expect(copy.modifierId).not.toEqual(id)
    expect(()=>makeSetModifierSettingsCmd(duplicate,layerId,copy.modifierId,{columns:6,rows:6})).not.toThrow()
    expect(()=>assertRasterLayerSupport(loaded,undefined,prepareRenderFrame(loaded,800).overrides,800)).not.toThrow()
    expect(()=>defaultRuntimeSceneCompiler.compile(loaded)).toThrow(/animated modifier/)
  })
})
