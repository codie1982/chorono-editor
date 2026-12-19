import { meshConnectivity } from '../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import type { MeshCorner, MeshFace } from '../poly/meshSnapshot'
import { triangulateMesh } from '../poly/meshTriangulation'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { topologyFingerprint } from '../stack/contracts'
import type { PolyStage } from '../stack/polyStackSource'
import { uvEdgeId } from '../../uv/uvTopology'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { collapse } from './collapse'
import { optimizeReport, targetTriangles, type OptimizeTarget } from './target'

export interface OptimizeSettings extends OptimizeTarget, Readonly<Record<string,unknown>> {
  faceIds: string[]
  inputFingerprint: string
}

/** Protect open edges, authored seams, splits, pins, hard normals, slots
 * and all faces outside the selected input domain. Explicitly pinned faces
 * retain their logical corner IDs. Selection uses hard membership only. */
function constraints(input:PolyStage,settings:OptimizeSettings) {
  const {mesh,mask,uv,faceSlots}=input
  const locked=new Set<string>(), fixed=new Set<string>(), ids=new Set(settings.faceIds)
  const selected=mask && new Set(mask)
  const slots=new Map<string,string>(), sample=new Map<string,MeshCorner>()
  const seams=new Set(uv.channels.flatMap(c=>[...c.seams??[],...c.cuts??[]]))
  if(ids.size && (topologyFingerprint(mesh)!==settings.inputFingerprint || mesh.faces.filter(f=>ids.has(f.id)).length!==ids.size))
    throw Error('Needs Rebind: capture the original Mesh Optimize face selection.')
  for(const edge of mesh.edges) if(edge.halfEdgeIds.length!==2 || seams.has(uvEdgeId(...edge.vertices))) edge.vertices.forEach(id=>locked.add(id))
  for(const f of mesh.faces){
    if((ids.size && !ids.has(f.id)) || f.corners.some(c=>(selected && !selected.has(c.vertexId)) ||
      uv.channels.some(ch=>ch.pins?.[c.halfEdgeId]))){
      fixed.add(f.id)
      f.corners.forEach(c=>locked.add(c.vertexId))
    }
    for(const c of f.corners){
      const id=c.vertexId, old=sample.get(id)
      if(old && (slots.get(id)!==faceSlots[f.id] || ['x','y','z'].some(axis=>Math.abs(old.normal[axis as 'x'|'y'|'z']-c.normal[axis as 'x'|'y'|'z'])>1e-6) ||
        uv.channels.some(ch=>{
          const a=ch.points[ch.corners[old.halfEdgeId]], b=ch.points[ch.corners[c.halfEdgeId]]
          return a[0]!==b[0] || a[1]!==b[1]
        }))) locked.add(id)
      slots.set(id,faceSlots[f.id])
      sample.set(id,c)
    }
  }
  return {locked,fixed,sample}
}

/** Evaluate an immutable M14 stage. Keep unselected polygons whole and
 * rebuild changed triangles with provenance-based IDs. No projection across
 * islands. Metadata with no unambiguous remap fails closed. */
export function optimizeNative(input:PolyStage,settings:OptimizeSettings,stage:string) {
  const {mesh,uv,mask}=input
  const before=mesh.faces.reduce((n,f)=>n+f.corners.length-2,0)
  const target=targetTriangles(settings,before)
  const {locked,fixed,sample}=constraints(input,settings)
  if(target===before) return input
  if(before>8192) throw Error('Mesh Optimize exceeds the 8192 triangle editable budget. Use Optimize and Import GLB.')
  if(input.faceDomain || input.restUvw || uv.channels.some(c=>c.packing)) throw Error('Needs Rebind: optimize before rest UVW, packing or render refinement.')
  const triangles=triangulateMesh(mesh)
  const {faces:loops,count,error}=collapse(mesh,triangles,locked,target,settings.error)
  const report=optimizeReport(before,count,target,error,mesh.vertices.length*96+count*3*192)
  if(count===before) return {...input,optimize:report}
  const faces:MeshFace[]=mesh.faces.filter(f=>fixed.has(f.id))
  const source=new Map<string,string>(), parents=new Map<string,string>()
  for(const f of faces){
    parents.set(f.id,f.id)
    f.corners.forEach(c=>source.set(c.halfEdgeId,c.halfEdgeId))
  }
  const roles=triangles.map((t,i)=>!loops[i].length || fixed.has(t.faceId)?'':[t.faceId,...t.corners.map(c=>c.halfEdgeId)].join('/'))
  const live=roles.filter(Boolean)
  const faceIds=generatedPolyIds('optimize-v1',stage,'f',live,mesh.faces.map(f=>f.id))
  const halfIds=generatedPolyIds('optimize-v1',stage,'h',live.flatMap(role=>[0,1,2].map(i=>role+'/'+i)),mesh.halfEdges.map(e=>e.id))
  roles.forEach((role,i)=>{
    if(!role) return
    const id=faceIds.get(role)!, t=triangles[i]
    const corners=loops[i].map((vertexId,k)=>{
      const original=t.corners[k].vertexId===vertexId?t.corners[k]:sample.get(vertexId)!
      const halfEdgeId=halfIds.get(role+'/'+k)!
      source.set(halfEdgeId,original.halfEdgeId)
      return {...original,halfEdgeId}
    })
    faces.push({id,outerHalfEdgeId:corners[0].halfEdgeId,corners})
    parents.set(id,t.faceId)
  })
  const active=new Set(faces.flatMap(f=>f.corners.map(c=>c.vertexId)))
  const result=meshConnectivity(mesh.vertices.filter(v=>active.has(v.id)),faces,mesh.edges)
  meshSnapshotToEditableSource(result)
  const channels=uv.channels.map(ch=>{
    const corners=Object.fromEntries(Array.from(source,([id,old])=>[id,ch.corners[old]]))
    const points=Object.fromEntries(Object.values(corners).map(id=>[id,ch.points[id]]))
    const winding=ch.winding && Object.fromEntries(Array.from(parents).filter(([,old])=>ch.winding![old]).map(([id,old])=>[id,ch.winding![old]]))
    return {...ch,corners,points,...(winding&&{winding})}
  })
  const output={...uv,channels}
  assertPrimitiveUvSource(output,result)
  const faceSlots=Object.fromEntries(Array.from(parents).filter(([,old])=>input.faceSlots[old]).map(([id,old])=>[id,input.faceSlots[old]]))
  return {mesh:result,uv:output,faceSlots,mask:mask?.filter(id=>active.has(id))??null,optimize:report}
}
