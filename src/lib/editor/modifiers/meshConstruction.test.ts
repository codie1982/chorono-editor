import { describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { StructuredGridMesh2DGenerator } from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { MeshFaceTopology } from '../../geometry/mesh2d/selection/MeshFaceTopology'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { defaultRuntimeSceneCompiler } from '../../export/runtime/RuntimeSceneCompiler'
import { makeExecuteModifierStackCmd, makeMeshTopologyCmd, prepareAddModifier } from './commands'
import { makeMeshLayerAction } from './meshLayerActions'
import type { ChronoScene } from '../../types'
import type { MeshToolKind } from '../../geometry/mesh2d/edit/topologyEdit'

/** An independent planar recipe with authored anchor and no live bindings. */
function grid(columns:number):ChronoScene {
  const layer={ ...newStructuredGridMesh2DLayer(),id:'part',mesh2d:new StructuredGridMesh2DGenerator().generate({columns,rows:1,width:200,height:100}) }
  return { ...emptyScene(),layers:[layer] }
}
const single=grid(1), pair=grid(2)
const edges=(...indices:number[]) => JSON.stringify(indices.map(i=>'grid:0:'+i))
const inner=JSON.stringify(['grid:0:1','grid:1:1'])
const firstFace=(s:ChronoScene) => new MeshFaceTopology(s.layers[0].mesh2d!.geometry).faces[0].id
const cases:[MeshToolKind,ChronoScene,string][]=[
  ['extrudeEdge',single,edges(0,1)],['divideEdge',pair,inner],['loopCut',pair,inner],
  ['slideEdge',pair,inner],['chamferEdge',pair,inner],['collapseEdge',single,edges(0,1)],
  ['detachFace',pair,firstFace(pair)],['mapFaceUV',pair,firstFace(pair)],['flipFace',single,firstFace(single)],
  ['insetFace',pair,firstFace(pair)],['extrudeFace',single,firstFace(single)],
  ['subdivideFace',pair,firstFace(pair)],['triangulateFace',pair,firstFace(pair)],
]
describe('native mesh editing command admission and portability',()=>{
  it.each(cases)('%s checks ownership, replays deterministically and undoes in one command',(kind,scene,id)=>{
    const source = scene.layers[0], topologyHash = source.mesh2d!.geometry.topology.topologyHash
    const edit = {kind,ids:[id],topologyHash,vertexId:'fresh',distance:8,slide:10}
    const cmd = makeMeshTopologyCmd(scene,'part','edit',edit)
    expect(()=>makeMeshTopologyCmd({...scene,layers:[{...source,locked:true}]},'part','edit',edit)).toThrow()
    expect(()=>cmd.execute({...scene})).toThrow()
    const next = cmd.execute(scene)
    expect(next.layers[0].transform).toEqual(source.transform)
    const restored = parseSceneJson(JSON.stringify(next),true)
    const replay = makeExecuteModifierStackCmd(restored,'part').execute(restored)
    expect(replay.layers[0].mesh2d!.geometry).toEqual(next.layers[0].mesh2d!.geometry)
    expect(defaultRuntimeSceneCompiler.compile(restored).layers[0]).toMatchObject({mesh2d:{geometry:next.layers[0].mesh2d!.geometry}})
    expect(cmd.undo(next)).toBe(scene)
    expect(cmd.execute(scene)).toEqual(next)
  })
  it.each(['Bend','Taper','Twist','Squeeze','Skew','Stretch','Noise','Wave','Ripple','UVWarp','Mirror','Relax'])('reopens the registered planar %s stack',name=>{
    const plan=prepareAddModifier(pair,'part','mesh'+name,undefined,name==='Mirror'?{}:{amount:.1})
    expect(plan.warning).toBeUndefined()
    const next=plan.command.execute(pair), restored=parseSceneJson(JSON.stringify(next),true)
    expect(makeExecuteModifierStackCmd(restored,'part').execute(restored).layers[0].mesh2d!.geometry).toEqual(next.layers[0].mesh2d!.geometry)
    expect(defaultRuntimeSceneCompiler.compile(restored).layers[0]).toMatchObject({mesh2d:{geometry:next.layers[0].mesh2d!.geometry}})
  })
  it('keeps a one-face material in place',()=>{
    const g=single.layers[0].mesh2d!.geometry
    const cmd=makeMeshLayerAction(single,'part',{action:'assignFaceMaterial',ids:[firstFace(single)],color:'#ff0000',topologyHash:g.topology.topologyHash})
    const after=cmd.execute(single)
    expect(after.layers).toHaveLength(1)
    expect(after.layers[0].style!.fill).toMatchObject({color:'#ff0000'})
    expect(cmd.undo(after)).toEqual(single)
  })
})
