import type { Mesh2DData } from '../../types/mesh2d'
import type { MeshSpatialPoint,MeshSpatialOperation } from './types'
import { assertMeshVertexDepth,assertSpatialOperation,MAX_SPATIAL_MESH_VERTICES } from './validation'
const RAD=Math.PI/180
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n))
/** Explicit XYZ evaluator over borrowed fixed topology and current planar XY.
 * Holds only immutable source references/scalars, owns no dense cache or native
 * resource. Call after planar skin; UV/indices/legacy positions are never written.
 * Vertex Z -> ordered Twist/Bend -> layer spatial model -> camera. Envelopes
 * scale angles/offsets rather than linearly collapsing a rotated surface.
 * Curve source: Mesh2D technical reference §8.4 (circular centerline + normal).
 * This adapter bends into XZ/YZ and implements true axial 3D twist, distinct from
 * the reference's proposed planar radial twist. It creates no volume/thickness. */
export class SpatialMesh {
  constructor(readonly mesh:Mesh2DData){
    if(mesh.geometry.topology.vertexIds.length>MAX_SPATIAL_MESH_VERTICES)throw new Error('Spatial mesh vertex budget exceeded.')
    if(mesh.spatial)assertMeshVertexDepth(mesh.spatial,mesh)
    if((mesh.spatialOperations?.length??0)>32)throw new Error('Spatial operation budget exceeded.')
    mesh.spatialOperations?.forEach(assertSpatialOperation)
  }
  /** One evaluated local XYZ point. Signed extents continue the terminal
   * tangent outside the bend interval; twist holds its endpoint rotation.
   * Small-angle series avoid cancellation and division by zero at zero bend. */
  point(index:number):MeshSpatialPoint{
    if(!Number.isInteger(index)||index<0||index>=this.mesh.geometry.topology.vertexIds.length)throw new RangeError('Invalid spatial vertex index.')
    const source=this.mesh.spatial,envelope=source?.envelope??1
    let p={x:this.mesh.geometry.positions[index*2],y:this.mesh.geometry.positions[index*2+1],z:(source?.z[index]??0)*envelope}
    for(const op of this.mesh.spatialOperations??[]){const weight=envelope*(op.kind==='bend'?(source?.bendEnvelope??1):(source?.twistEnvelope??1));p=applyOperation(p,op,weight)}
    if(![p.x,p.y,p.z].every(Number.isFinite))throw new Error('Spatial deformation produced a non-finite point.')
    return p
  }
  /** Fill caller-owned XYZ render storage only after resource admission.
   * Float32 precision belongs to GPU preparation; source calculations use double. */
  writePositions(target:Float32Array):void{
    if(target.length!==this.mesh.geometry.topology.vertexIds.length*3)throw new RangeError('Spatial position buffer size mismatch.')
    for(let i=0;i<target.length/3;i++){const p=this.point(i);target[i*3]=p.x;target[i*3+1]=p.y;target[i*3+2]=p.z;if(!Number.isFinite(target[i*3])||!Number.isFinite(target[i*3+1])||!Number.isFinite(target[i*3+2]))throw new RangeError('Spatial positions exceed Float32 render precision.')}
  }
}
/** Apply one typed operation without touching topology or an earlier point. */
function applyOperation(p:MeshSpatialPoint,op:MeshSpatialOperation,weight:number):MeshSpatialPoint{
  const x=p.x-op.originX,y=p.y-op.originY,s=op.axis==='x'?x:y,L=op.lengthPx,t=clamp(s/L,0,1),angle=op.angleDeg*RAD*weight
  if(op.kind==='twist'){
    const a=angle*t,c=Math.cos(a),sin=Math.sin(a)
    return op.axis==='y'?{x:op.originX+x*c+p.z*sin,y:p.y,z:-x*sin+p.z*c}:{x:p.x,y:op.originY+y*c-p.z*sin,z:y*sin+p.z*c}
  }
  const d=t*L,a=angle*t,c=Math.cos(a),sin=Math.sin(a),tail=s-d
  const sinc=Math.abs(a)<1e-4?1-a*a/6+a**4/120:sin/a
  const cosc=Math.abs(a)<1e-4?a/2-a**3/24+a**5/720:(1-c)/a
  const axial=d*sinc+tail*c-p.z*sin,z=d*cosc+tail*sin+p.z*c
  return op.axis==='x'?{x:op.originX+axial,y:p.y,z}:{x:p.x,y:op.originY+axial,z}
}
