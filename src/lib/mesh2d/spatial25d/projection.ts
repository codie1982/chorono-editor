import { Vector3 } from 'three'
import type { Layer } from '../../types'
import type { PathBounds } from '../../geometry/computePathBounds'
import type { SpatialFrame,SpatialPoint } from '../../depth25d/SpatialFrame'
import { SpatialMesh } from './SpatialMesh'

/** Actual triangle bounds, including near-plane edge intersections. The frame
 * owns camera math; the mesh owns vertex XYZ/topology. No raster/GPU dependency. */
export function spatialMeshBounds(frame:SpatialFrame,layer:Layer):PathBounds|null{
  const surface=new SpatialMesh(layer.mesh2d!),indices=surface.mesh.geometry.topology.triangleIndices
  function* polygons(){for(let i=0;i<indices.length;i+=3)yield [surface.point(indices[i]),surface.point(indices[i+1]),surface.point(indices[i+2])]}
  return frame.boundsPolygons(layer,polygons())
}
/** Nearest double-sided XYZ triangle intersection in camera depth. This never
 * inverse-projects a deformed surface onto an imaginary flat card. Near-clipped
 * triangles remain queryable in their visible region. Source is borrowed. */
export function pickSpatialMesh(frame:SpatialFrame,layer:Layer,point:{x:number;y:number}):{triangle:number;depth:number}|null{
  const surface=new SpatialMesh(layer.mesh2d!),indices=surface.mesh.geometry.topology.triangleIndices,matrix=frame.cameraModel(layer),ray=frame.cameraRay(point)
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),hit=new Vector3()
  let result:{triangle:number;depth:number}|null=null
  const vertex=(v:Vector3,index:number)=>{const p=surface.point(index);return v.set(p.x,p.y,p.z).applyMatrix4(matrix)}
  for(let i=0;i<indices.length;i+=3)if(ray.intersectTriangle(vertex(a,indices[i]),vertex(b,indices[i+1]),vertex(c,indices[i+2]),false,hit)&&hit.z>=frame.near&&(!result||hit.z<result.depth))result={triangle:i/3,depth:hit.z}
  return result
}
/** Project stable source vertices in one camera basis. null means behind near;
 * returned arrays belong to this UI frame and never enter source or Undo. */
export function projectSpatialVertices(frame:SpatialFrame,layer:Layer):readonly (SpatialPoint|null)[]{
  const surface=new SpatialMesh(layer.mesh2d!),matrix=frame.cameraModel(layer),v=new Vector3()
  return surface.mesh.geometry.topology.vertexIds.map((_,i)=>{const p=surface.point(i);return frame.projectCameraPoint(v.set(p.x,p.y,p.z).applyMatrix4(matrix))})
}
