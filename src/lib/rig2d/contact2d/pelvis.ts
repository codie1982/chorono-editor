import type { Layer } from '../../types'
import { getLayerValue,type OverrideMap } from '../../evaluator'
import { readJoint,length,subtract } from '../pose'

/** Intersect leg reach intervals along a shared free pelvis driver's parent Y.
 * This bounded one-axis correction never changes authored source, bone lengths
 * or foot goals. Conflicting intervals minimize weighted squared violation;
 * ordinary IK retains its explicit reach/limit diagnostic. Targets and driver are siblings.
 * Input poses come from the pre-contact rig; the output starts from raw source
 * overrides so pivot links are applied exactly once by the final rig pass. */
export function compensateContactPelvis(layers:readonly Layer[],source:OverrideMap,posed:OverrideMap,requests:readonly {foot:Layer;max:number;weight:number;driverId:string}[]):OverrideMap {
  let result=source
  const groups=new Map<string,typeof requests[number][]>()
  for(const request of requests){const group=groups.get(request.driverId)??[];group.push(request);groups.set(request.driverId,group)}
  for(const [id,feet] of Array.from(groups)){
    const driver=layers.find(l=>l.id===id);if(!driver||driver.pivotLink2d||driver.twoBoneIK2d)continue
    const bound=Math.min(...feet.map(f=>f.max))*Math.max(...feet.map(f=>f.weight)),intervals:{low:number;high:number;weight:number}[]=[];let valid=true
    for(const {foot,weight} of feet){
      const upper=layers.find(l=>l.twoBoneIK2d?.targetId===foot.id),lower=layers.find(l=>l.id===upper?.twoBoneIK2d?.lowerId)
      if(!upper||!lower||upper.pivotLink2d?.driverId!==id||driver.parentId!==upper.parentId||foot.parentId!==upper.parentId){valid=false;break}
      const root=readJoint(upper,posed),elbow=readJoint(lower,posed),goal=readJoint(foot,source),ik=upper.twoBoneIK2d!
      const a=length(subtract(elbow.pivot,root.pivot)),b=Math.hypot(elbow.sx*ik.tip.x,elbow.sy*ik.tip.y),dx=goal.pivot.x-root.pivot.x
      const reach=Math.sqrt(Math.max(0,(a+b)**2-dx**2)),centre=goal.pivot.y-root.pivot.y
      intervals.push({low:centre-reach,high:centre+reach,weight})
    }
    if(!valid||!bound)continue
    // Weighted squared interval-distance is convex. A tiny regularizer selects
    // the nearest-to-source solution in a flat feasible region. Fixed bisection
    // is deterministic and blends a newly entering second foot continuously.
    const derivative=(y:number)=>intervals.reduce((sum,v)=>sum+v.weight*(y-Math.max(v.low,Math.min(v.high,y))),y*1e-8)
    let lo=-bound,hi=bound
    for(let i=0;i<56;i++){const mid=(lo+hi)/2;if(derivative(mid)<0)lo=mid;else hi=mid}
    const dy=(lo+hi)/2;if(Math.abs(dy)<1e-8)continue
    if(result===source)result=new Map(source)
    result.set(`layers.${id}.transform.y`,getLayerValue(source,id,'transform.y',driver.transform.y)+dy)
  }
  return result
}
