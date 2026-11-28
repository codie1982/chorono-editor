import type { Vec2 } from '../../geometry/CoordinateSystem'
export interface StrandCircle {center:Vec2;radius:number}
const TAU=2*Math.PI
/** Minimum segment/circle signed clearance in composition px, including both
 * endpoints. Tangency is allowed within 1e-6 px; no polygon/self collision. */
export function segmentClearance(start:Vec2,angle:number,length:number,c:StrandCircle):number{
  const ux=Math.cos(angle),uy=Math.sin(angle),dx=c.center.x-start.x,dy=c.center.y-start.y,t=Math.max(0,Math.min(length,dx*ux+dy*uy))
  return Math.hypot(dx-t*ux,dy-t*uy)-c.radius
}
/** Project a fixed-length segment onto the closest permitted heading in the
 * inclusive rest±limit interval. Candidate boundaries are analytic circle
 * tangent/endpoint intersections. Returns null if no feasible heading exists;
 * a pinned point inside a collider is never silently moved or shortened. */
export function avoidStrandCircles(start:Vec2,length:number,wanted:number,rest:number,limit:number,circles:readonly StrandCircle[]):number|null{
  const lo=rest-limit,hi=rest+limit,candidates=[Math.max(lo,Math.min(hi,wanted)),lo,hi]
  for(const c of circles){const dx=c.center.x-start.x,dy=c.center.y-start.y,d=Math.hypot(dx,dy)
    if(d<c.radius-1e-6)return null
    if(length<d-c.radius-1e-6)continue
    const tangent=Math.sqrt(Math.max(0,d*d-c.radius*c.radius))
    const half=length>=tangent?Math.asin(Math.min(1,c.radius/Math.max(d,1e-12))):Math.acos(Math.max(-1,Math.min(1,(d*d+length*length-c.radius*c.radius)/(2*d*length))))
    const center=Math.atan2(dy,dx),turn=Math.round((rest-center)/TAU)
    for(let k=turn-1;k<=turn+1;k++)for(const sign of [-1,1])candidates.push(center+k*TAU+sign*(half+1e-7))
  }
  let best:number|null=null,error=Infinity
  for(const angle of candidates)if(angle>=lo-1e-10&&angle<=hi+1e-10&&circles.every(c=>segmentClearance(start,angle,length,c)>=-1e-6)){
    const delta=Math.abs(angle-wanted);if(delta<error){best=angle;error=delta}
  }
  return best
}
