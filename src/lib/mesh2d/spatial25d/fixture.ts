import { emptyScene,newRectLayer } from '../../defaults'
import type { ChronoScene } from '../../types'
import { StructuredGridMesh2DGenerator } from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { newDepth25DCamera } from '../../depth25d/camera'
import { makeMeshDepthCommand } from './commands'
/** Native planar mesh and independent optical camera, no 3D workspace. */
export function spatialMeshFixture(columns=1,rows=1):ChronoScene{
  const base=emptyScene(),rect=newRectLayer(),mesh={...rect,id:'surface',name:'Depth mesh',type:'mesh2d' as const,transform:{...rect.transform,x:250,y:150,anchorX:0,anchorY:0},mesh2d:new StructuredGridMesh2DGenerator().generate({width:100,height:100,columns,rows})}
  const source={...base,composition:{...base.composition,width:400,height:300,durationMs:2000,depth25d:{schemaVersion:2 as const,enabled:true,cameraId:'camera'}},layers:[{...newDepth25DCamera(),id:'camera'},mesh],timelines:[{id:'motion',autoplay:false,loop:false,durationMs:2000,tracks:[]}]}
  return makeMeshDepthCommand(source,'surface',{kind:'bind'},'perspective').execute(source)
}
