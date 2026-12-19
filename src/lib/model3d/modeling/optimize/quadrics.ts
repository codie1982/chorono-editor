import type { ModelVector } from '../../content/types'
import { meshFaceAreaVector } from '../poly/meshTriangulation'

/** Garland & Heckbert §3, handbook (08.11). Row-major homogeneous
 * plane quadric in local metres. Zero or unresolved faces cannot contribute. */
export function planeQuadric(points: ModelVector[]) {
  const {x,y,z}=meshFaceAreaVector(points), a=points[0], length=Math.hypot(x,y,z)
  if (length<1e-18) throw Error('Degenerate Mesh Optimize input.')
  const q=[x,y,z,-x*a.x-y*a.y-z*a.z].map(v=>v/length)
  return q.flatMap(v=>q.map(w=>v*w))
}

/** Squared metre error. Round-off near a surface may be slightly negative. */
export function quadricCost(q:number[],p:ModelVector) {
  const v=[p.x,p.y,p.z,1]
  return Math.max(0,q.reduce((sum,k,i)=>sum+k*v[i>>2]*v[i%4],0))
}

/** Continuous reference optimum, independent of production endpoint constraints.
 * Solve the 3×3 stationary equations with partial pivoting. At a singular
 * pivot (1e-12 relative), choose the least-cost endpoint or midpoint. */
export function referenceOptimum(q:number[],a:ModelVector,b:ModelVector) {
  const rows=[0,4,8].map(i=>q.slice(i,i+4))
  const scale=Math.max(...rows.flatMap(row=>row.slice(0,3).map(Math.abs)))
  for(let i=0;i<3;i++){
    for(let j=i+1;j<3;j++) if(Math.abs(rows[j][i])>Math.abs(rows[i][i])) [rows[i],rows[j]]=[rows[j],rows[i]]
    if(Math.abs(rows[i][i])<=scale*1e-12) {
      return [a,b,{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2}].sort((p,r)=>quadricCost(q,p)-quadricCost(q,r))[0]
    }
    rows[i]=rows[i].map(x=>x/rows[i][i])
    for(let j=0;j<3;j++) if(i!==j) rows[j]=rows[j].map((x,k)=>x-rows[j][i]*rows[i][k])
  }
  return {x:-rows[0][3],y:-rows[1][3],z:-rows[2][3]}
}

interface Candidate {a:string;b:string;cost:number;revision:number}
/** Lowest cost first with deterministic ordered endpoint IDs, independent of
 * locale. The caller owns adjacency revisions and discards stale entries. */
function earlier(x:Candidate,y:Candidate) {
  return x.cost===y.cost ? x.a===y.a?x.b<y.b:x.a<y.a : x.cost<y.cost
}

/** M14's local edge heap. O(log n) insertion/removal, no external state.
 * Equal-cost alternatives are decided by source IDs, never insertion order. */
export class EdgeQueue {
  private readonly items: Candidate[]=[]
  /** Insert one immutable edge candidate. */
  push(item:Candidate) {
    const h=this.items
    if (h.length>=100000) throw Error('Mesh Optimize adjacency budget exceeded. Reduce the editable mesh first.')
    let i=h.length
    while(i && earlier(item,h[(i-1)>>1])) { h[i]=h[(i-1)>>1];i=(i-1)>>1 }
    h[i]=item
  }
  /** Transfer the cheapest candidate or return undefined on exhaustion. */
  pop(){
    const h=this.items, first=h[0], last=h.pop()
    if(last && h.length){
      let i=0
      while(2*i+1<h.length){
        let j=2*i+1
        if(j+1<h.length && earlier(h[j+1],h[j])) j++
        if(!earlier(h[j],last)) break
        h[i]=h[j]
        i=j
      }
      h[i]=last
    }
    return first
  }
}
