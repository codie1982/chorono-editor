import { InstancedMesh, Matrix3, Matrix4, Mesh, Raycaster, SkinnedMesh, Vector3, type Object3D, type OrthographicCamera, type Vector2 } from 'three'
import { scaleSkinInfluences } from '../../../animation/skin/skinInfluences'

export const regionLabels = {
  'eye.L':'Left eye', 'eye.R':'Right eye', mouth:'Mouth',
  'brow.L':'Left brow', 'brow.R':'Right brow', 'cheek.L':'Left cheek', 'cheek.R':'Right cheek',
}
export type RegionId = keyof typeof regionLabels
export const regionIds = Object.keys(regionLabels) as RegionId[]
export interface RegionSettings {
  width:number; height:number; rotation:number; offset:number; relief:number; shape:number; color:string
}

/** A local brush in normalized placement world space. No links to the borrowed
 * mesh, camera or renderer survive the pick. Radii use placement units. */
export interface FaceRegion extends RegionSettings {
  id:RegionId; parent:number; center:Vector3; right:Vector3; up:Vector3; normal:Vector3
  rx:number; ry:number; depths:number[]; bindToWorld:Matrix4
  skin?: { joints:number[]; weights:number[] }
}

/** Width, height, depth and shape are percentages, rotation is in degrees. */
export function regionDefaults(id:RegionId):RegionSettings {
  const color = id.startsWith('eye') ? '#376477' : id === 'mouth' ? '#ba5964'
    : id.startsWith('brow') ? '#412a28' : '#ea947f'
  return {width:100,height:100,rotation:0,offset:0,relief:100,shape:100,color}
}

/** Interpolate JOINTS_0 by joint number, retain four largest contributions
 * (lower index wins ties) and normalize. The whole small feature follows
 * the centre sample. Invert the same blended bind transform when exporting. */
function skinFrame(mesh:SkinnedMesh, vertices:number[], bary:Vector3) {
  const {skinWeight,skinIndex} = mesh.geometry.attributes
  const sums = new Map<number,number>()
  vertices.forEach((vertex,i) => {
    for (let j=0;j<4;j++) {
      const id = skinIndex.getComponent(vertex,j)
      const weight = skinWeight.getComponent(vertex,j)*bary.getComponent(i)
      if (weight > 0) sums.set(id,(sums.get(id) ?? 0)+weight)
    }
  })
  const rows = Array.from(sums,([id,weight])=>({boneId:String(id),weight}))
    .sort((a,b)=>b.weight-a.weight || Number(a.boneId)-Number(b.boneId))
  const influences = scaleSkinInfluences(rows.slice(0,4),1)
  const joints = [0,0,0,0], weights = [0,0,0,0]
  const transform = new Matrix4().multiplyScalar(0)
  influences.forEach(({boneId,weight},i) => {
    const id = Number(boneId), bone = mesh.skeleton.bones[id]
    if (!bone || id > 65535) throw Error('Invalid joint at the selected surface.')
    joints[i] = id
    weights[i] = weight
    const matrix = new Matrix4().multiplyMatrices(bone.matrixWorld, mesh.skeleton.boneInverses[id])
    matrix.elements.forEach((v,k)=>{transform.elements[k]+=weight*v})
  })
  // glTF loader binds new skinned primitives with identity bindMatrix.
  return {skin:{joints,weights},bindToWorld:transform}
}

/** Pick the closest visible triangle in a rest placement. NDC centre plus
 * orthographic half-extents in world units. The mesh is borrowed for this pick.
 * An edge-on view or singular transform cannot define a stable brush. */
export function pickSurface(root:Object3D,camera:OrthographicCamera,ndc:Vector2,rx:number,ry:number) {
  if (!(rx>0 && ry>0 && Number.isFinite(rx+ry))) throw Error('Select a larger area.')
  root.updateMatrixWorld(true)
  camera.updateMatrixWorld()
  const candidates:Mesh[] = []
  root.traverseVisible(child => {
    if (child instanceof Mesh && !(child instanceof InstancedMesh) &&
      (Array.isArray(child.material) ? child.material.some(m=>m.visible) : child.material.visible)) candidates.push(child)
  })
  const ray = new Raycaster()
  ray.setFromCamera(ndc,camera)
  const hit = ray.intersectObjects(candidates,false)[0]
  if (!hit?.face || !hit.barycoord || !(hit.object instanceof Mesh)) throw Error('Centre the selection on a visible mesh.')
  const mesh = hit.object
  let owner:Object3D = mesh
  while (!owner.userData.choronoNode && owner.parent) owner = owner.parent
  if (!/^n\d+$/.test(owner.userData.choronoNode)) throw Error('This surface has no editable model node.')
  const parent = Number(owner.userData.choronoNode.slice(1))
  const {a,b,c} = hit.face
  const frame = mesh instanceof SkinnedMesh ? skinFrame(mesh,[a,b,c],hit.barycoord) : {bindToWorld:owner.matrixWorld.clone()}
  const m = frame.bindToWorld
  const scale = m.getMaxScaleOnAxis()
  if (!(Math.abs(m.determinant()) > 1e-10*scale**3)) throw Error('Choose a surface with non-zero scale.')
  const n = mesh instanceof SkinnedMesh ? hit.face.normal : hit.normal ?? hit.face.normal
  const normal = n.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(mesh.matrixWorld))
  if (normal.dot(ray.ray.direction)>0) normal.negate()
  if (normal.dot(ray.ray.direction)>-.12) throw Error('Orbit to face this surface more directly.')
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld,0).projectOnPlane(normal).normalize()
  const up = new Vector3().crossVectors(normal,right).normalize()
  const center = hit.point.clone()
  return {mesh,triangle:hit.faceIndex,parent,center,right,up,normal,rx,ry,...frame}
}

/** Legacy offline patch generation additionally samples four depth probes. */
export function pickRegion(root:Object3D,camera:OrthographicCamera,ndc:Vector2,rx:number,ry:number,id:RegionId):FaceRegion {
  const {mesh,triangle:_,parent,center,right,up,normal,...frame} = pickSurface(root,camera,ndc,rx,ry)
  const depths = [rx,-rx,ry,-ry].map((radius,i) => {
    const limit = Math.abs(radius)*.75
    const start = center.clone().addScaledVector(i<2 ? right : up,radius).addScaledVector(normal,limit)
    const probe = new Raycaster(start,normal.clone().negate(),0,2*limit)
    const edge = probe.intersectObject(mesh,false)[0]
    return edge ? limit-edge.distance : 0
  })
  return {id,parent,center,right,up,normal,depths,...frame,...regionDefaults(id)}
}
