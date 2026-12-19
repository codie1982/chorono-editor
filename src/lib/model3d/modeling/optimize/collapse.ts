import type { MeshSnapshot } from '../poly/meshSnapshot'
import { meshFaceAreaVector, type MeshRenderTriangle } from '../poly/meshTriangulation'
import { EdgeQueue, planeQuadric, quadricCost } from './quadrics'

/** Endpoint-only edge collapse on the selected portion of a manifold.
 * Locked vertices cannot move or disappear. Validate the link condition,
 * duplicate faces, area and winding before mutating private adjacency.
 * Cost is sqrt(accumulated plane error) / longest bounding-box axis.
 * This conservative bound is distinct from meshoptimizer's weighted error. */
export function collapse(mesh:MeshSnapshot, triangles:readonly MeshRenderTriangle[], locked:Set<string>, target:number, limit:number) {
  const vertices=new Map(mesh.vertices.map(v=>[v.id,{p:v.position,q:Array<number>(16).fill(0),fan:new Set<number>(),revision:0}]))
  const scale=Math.max(...(['x','y','z'] as const).map(axis=>{
    const values=mesh.vertices.map(v=>v.position[axis])
    return Math.max(...values)-Math.min(...values)
  }))
  const p=(id:string)=>vertices.get(id)!.p
  const faces=triangles.map(({corners},index)=>{
    const ids=corners.map(c=>c.vertexId), q=planeQuadric(ids.map(p))
    for(const id of ids){
      const v=vertices.get(id)!
      v.fan.add(index)
      v.q=v.q.map((x,i)=>x+q[i])
    }
    return ids
  })
  const queue=new EdgeQueue()
  const adjacent=(id:string)=>{
    const ids=new Set<string>()
    vertices.get(id)!.fan.forEach(f=>faces[f].forEach(v=>ids.add(v)))
    ids.delete(id)
    return ids
  }
  const schedule=(a:string,b:string)=>{
    if(locked.has(a)||locked.has(b)) return
    const u=vertices.get(a)!,v=vertices.get(b)!
    const q=u.q.map((x,i)=>x+v.q[i])
    const cost=Math.sqrt(quadricCost(q,u.p))/scale
    if(cost<=limit) queue.push({a,b,cost,revision:Math.max(u.revision,v.revision)})
  }
  vertices.forEach((_,id)=>adjacent(id).forEach(other=>schedule(id,other)))
  let count=faces.length, error=0, revision=0
  while(count-2>=target){
    const candidate=queue.pop()
    if(!candidate) break
    const {a,b,cost}=candidate, u=vertices.get(a),v=vertices.get(b)
    if(!u || !v || candidate.revision!==Math.max(u.revision,v.revision)) continue
    const joint=Array.from(u.fan).filter(f=>v.fan.has(f))
    if(joint.length!==2) continue
    const around=adjacent(a), other=adjacent(b)
    if(Array.from(other).filter(id=>around.has(id)).length!==2) continue
    const local=new Set([...Array.from(u.fan),...Array.from(v.fan)])
    const keys=new Set<string>()
    const changes=new Map<number,string[]>()
    let valid=true
    for(const f of Array.from(local)){
      if(joint.includes(f)) continue
      const old=faces[f], next=old.map(id=>id===b?a:id), key=next.slice().sort().join('/')
      const n=meshFaceAreaVector(old.map(p)), m=meshFaceAreaVector(next.map(p))
      if(keys.has(key) || n.x*m.x+n.y*m.y+n.z*m.z<=0 || Math.hypot(m.x,m.y,m.z)<1e-18){valid=false;break}
      keys.add(key)
      changes.set(f,next)
    }
    if(!valid) continue
    for(const f of joint){
      faces[f].forEach(id=>vertices.get(id)!.fan.delete(f))
      faces[f]=[]
    }
    changes.forEach((ids,f)=>{faces[f]=ids;if(ids.includes(a))u.fan.add(f)})
    u.q=u.q.map((x,i)=>x+v.q[i])
    vertices.delete(b)
    count-=2
    error=Math.max(error,cost)
    revision++
    other.forEach(id=>around.add(id))
    around.delete(b)
    around.forEach(id=>{vertices.get(id)!.revision=revision})
    around.forEach(id=>adjacent(id).forEach(neighbor=>{
      schedule(id,neighbor)
      if(!around.has(neighbor)) schedule(neighbor,id)
    }))
  }
  return {faces,count,error}
}
