import { isSpatialMeshModifierType } from './types'
import type { Mesh2DData } from '../../types/mesh2d'
import type { ChronoScene,Layer } from '../../types'
import type { MeshSpatialOperation,MeshVertexDepth25D } from './types'
const finite=(v:unknown,a:number,b:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b
export const MAX_SPATIAL_MESH_VERTICES=65536
export const MAX_VERTEX_DEPTH_PX=100000
/** New source capability only; ordinary Mesh2D/Matrix2D stay unchanged. */
export function hasSpatialMesh(layer:Layer):boolean{return !!(layer.mesh2d?.spatial||layer.mesh2d?.spatialOperations?.length||layer.modifierStack?.modifiers.some(m=>m.enabled&&isSpatialMeshModifierType(m.type)))}
/** Validate exact stable-ID binding and finite source dimensional attributes.
 * A topology edit needs an explicit clear/rebind; equal vertex counts alone do
 * not authorize remapping to different vertices. Input is borrowed. */
export function assertMeshVertexDepth(value:MeshVertexDepth25D,mesh:Mesh2DData):void{
  const t=mesh.geometry.topology
  if(!value||value.version!==1||value.topologyHash!==t.topologyHash||!Array.isArray(value.vertexIds)||!Array.isArray(value.z)||value.vertexIds.length!==t.vertexIds.length||value.z.length!==t.vertexIds.length||value.z.length>MAX_SPATIAL_MESH_VERTICES||t.vertexIds.some((id,i)=>value.vertexIds[i]!==id||!finite(value.z[i],-MAX_VERTEX_DEPTH_PX,MAX_VERTEX_DEPTH_PX))||!finite(value.envelope,0,1)||!finite(value.bendEnvelope,-1,1)||!finite(value.twistEnvelope,-1,1))throw new Error('Invalid/stale vertex depth binding. Clear and rebind Z after changing topology.')
}
/** Bounded ordered recipe. Signed extent chooses either axial direction;
 * |extent| >= .01 px. Angles are degrees, origin is mesh-local XY. */
export function assertSpatialOperation(value:MeshSpatialOperation):void{
  if(!value||value.version!==1||typeof value.id!=='string'||!value.id.length||value.id.length>128||!['bend','twist'].includes(value.kind)||!['x','y'].includes(value.axis)||!finite(value.originX,-1e6,1e6)||!finite(value.originY,-1e6,1e6)||!finite(value.lengthPx,-1e6,1e6)||Math.abs(value.lengthPx)<.01||!finite(value.angleDeg,-720,720))throw new Error('Invalid spatial Bend/Twist recipe.')
}
/** No source XY mutation. Geometry/UV remain owned by existing Mesh2D validators;
 * this admission owns only Z binding, operation budgets and render capability. */
export function assertSpatialMeshLayer(layer:Layer):void{
  if(!hasSpatialMesh(layer))return
  const mesh=layer.mesh2d!
  if(layer.type!=='mesh2d'||!mesh||layer.instanceOf)throw new Error('Vertex Z requires an independent Mesh2D. Use Copy.')
  assertSpatialMeshData(mesh)
  if(layer.contactSurface2d||layer.surfaceInk2d)throw new Error('Planar foot contact/coverage cannot follow vertex Z. A spatial surface adapter is required.')
}
/** Source admission across native commands and portable parsing. A disabled
 * output camera may retain this editable source; an enabled v1 affine camera
 * cannot pretend to render XYZ. Instances of spatial sources are explicit errors. */
export function assertSceneSpatialMeshes(scene:Pick<ChronoScene,'layers'|'composition'>):void{
  scene.layers.forEach(assertSpatialMeshLayer)
  if(!scene.layers.some(hasSpatialMesh))return
  const byId=new Map(scene.layers.map(l=>[l.id,l]))
  for(const layer of scene.layers)if(layer.instanceOf){let source=byId.get(layer.instanceOf);const seen=new Set<string>();while(source&&!seen.has(source.id)&&seen.size<128){seen.add(source.id);if(hasSpatialMesh(source))throw new Error('Vertex Z sources require independent Copy.');source=source.instanceOf?byId.get(source.instanceOf):undefined}} 
  if(scene.layers.some(hasSpatialMesh)&&scene.composition.depth25d?.enabled&&scene.composition.depth25d.schemaVersion!==2)throw new Error('Vertex Z requires the v2 Perspective viewport/output camera.')
}

/** Public dimensional-payload contract used by the generic geometry stack. */
export function assertSpatialMeshData(mesh:Mesh2DData):void{
  if(mesh.geometry.topology.vertexIds.length>MAX_SPATIAL_MESH_VERTICES)throw new Error('Vertex Z supports at most 65536 vertices per mesh.')
  if(mesh.spatial)assertMeshVertexDepth(mesh.spatial,mesh)
  if(mesh.spatialOperations){if(!Array.isArray(mesh.spatialOperations)||mesh.spatialOperations.length>32)throw new Error('At most 32 spatial operations per mesh.');mesh.spatialOperations.forEach(assertSpatialOperation)}
  if(mesh.deformation)throw new Error('Binary XY deformation clips need an explicit spatial media adapter; use a live skin or source mesh.')
}
