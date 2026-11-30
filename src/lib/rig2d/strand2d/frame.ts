import type { ChronoScene,Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { getLayerValue } from '../../evaluator'
import { stepSpring,type SpringState } from '../../animation/physics/spring'
import { avoidStrandCircles } from './collision'
import { assertSceneStrands } from './validation'
import { strandSample,strandSamples,type StrandSample } from './sampling'
import type { StrandIssue,StrandPose } from './types'
const DT=1000/120,RAD=Math.PI/180,TAU=2*Math.PI
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x))
const nearest=(angle:number,reference:number)=>angle+TAU*Math.round((reference-angle)/TAU)

/** Evaluate one causal angular spring chain on an absolute 120 Hz clock.
 * Reuses stepSpring's mass/damper equation (mass 1). A four-second bounded
 * warmup replaces older history; f>=1 Hz and damping .5..1.5 make the discarded
 * free response small, not mathematically zero. This is a stylized finite-memory
 * controller, not full cloth, exact infinite-history dynamics or collision
 * impulse simulation. A fractional final step never changes the grid history.
 * Root pins and segment lengths are reconstructed exactly; circle projection
 * is applied to the final pose with an explicit failure when infeasible. */
function solve(scene:ChronoScene,owner:Layer,time:number,sample:(t:number)=>StrandSample):{points:StrandPose['points'];angles:number[];current:StrandSample}{
  const s=owner.strand2d!,whole=Math.floor(time/DT),start=Math.max(0,whole-480),limit=s.maxAngleDeg*RAD
  const rest=s.rest.map(r=>Math.atan2(r.vector.y,r.vector.x)),frequencies=s.rest.map((_,i)=>Math.max(1,s.frequencyHz/(1+s.tipFlexibility*i)))
  let previous=sample(start*DT),rootAngle=previous.angle,previousVelocity={x:0,y:0}
  const states:SpringState[]=rest.map(a=>({value:rootAngle+a,velocity:0}))
  const advance=(t:number,dt:number)=>{
    const current=sample(t);rootAngle=nearest(current.angle,rootAngle)
    const velocity={x:(current.point.x-previous.point.x)/(dt/1000),y:(current.point.y-previous.point.y)/(dt/1000)}
    const acceleration={x:(velocity.x-previousVelocity.x)/(dt/1000),y:(velocity.y-previousVelocity.y)/(dt/1000)}
    const pulse=t>=s.wind.startMs&&t<s.wind.endMs,phase=(s.wind.seed%10007)*.071
    const gust=pulse?1+s.wind.gust*(.65*Math.sin(t/1000*s.wind.frequencyHz*TAU+phase)+.35*Math.sin(t/1000*s.wind.frequencyHz*TAU*1.73+phase*2)):0
    for(let i=0;i<states.length;i++){
      const heading=rootAngle+rest[i],length=Math.hypot(s.rest[i].vector.x,s.rest[i].vector.y)*current.scale,w=TAU*frequencies[i]
      const forceX=s.wind.x*gust-s.inertia*acceleration.x,forceY=s.wind.y*gust-s.inertia*acceleration.y
      const torque=(Math.cos(heading)*forceY-Math.sin(heading)*forceX)/(Math.max(1,length)*w*w)
      const target=heading+clamp(torque,-limit,limit)
      states[i]=stepSpring(states[i],target,dt,{mass:1,stiffness:w*w,damping:2*s.dampingRatio*w})
      if(!Number.isFinite(states[i].value))throw new Error('Spring strand produced an invalid pose.')
    }
    previous=current;previousVelocity=velocity
  }
  for(let k=start+1;k<=whole;k++)advance(k*DT,DT)
  const tail=time-whole*DT;if(tail>1e-7)advance(time,tail)
  const current=sample(time),points=[current.point],angles:number[]=[]
  for(let i=0;i<states.length;i++){
    const length=Math.hypot(s.rest[i].vector.x,s.rest[i].vector.y)*current.scale,reference=nearest(current.angle+rest[i],states[i].value)
    const angle=avoidStrandCircles(points[i],length,states[i].value,reference,limit,current.circles)
    if(angle===null)throw new Error('Strand/circle constraints have no feasible pose. Move the collider/root or widen the angle limit.')
    angles.push(angle);points.push({x:points[i].x+length*Math.cos(angle),y:points[i].y+length*Math.sin(angle)})
  }
  return {points,angles,current}
}

/** Add secondary poses after ordinary contact/IK. History uses only immutable
 * authored timelines/default parameters. Live host roots that disagree with
 * that history reject explicitly; SM/external clocks and stateful curve springs
 * require a prior source-key bake. No controller overwrites a partial chain on
 * failure. Returned fixed IDs let ordinary external pivot followers consume
 * final bone poses without applying a second link to the simulated nodes. */
export function evaluateStrands(scene:ChronoScene,timeMs:number,base:OverrideMap,authored:(t:number)=>OverrideMap):{overrides:OverrideMap;fixed:ReadonlySet<string>;poses:readonly StrandPose[];issues:readonly StrandIssue[]}{
  const owners=scene.layers.filter(l=>l.strand2d?.enabled),issues:StrandIssue[]=[],poses:StrandPose[]=[],fixed=new Set<string>()
  if(!owners.length)return {overrides:base,fixed,poses,issues}
  let result=base
  try{
    assertSceneStrands(scene)
    if(!Number.isFinite(timeMs)||timeMs<0||timeMs>86400000)throw new Error('Strand time must be finite nonnegative composition milliseconds.')
    if(scene.stateMachines?.length||scene.timelines.some(t=>t.tracks.some(k=>[...(k.modifiers??[]),...k.keyframes.flatMap(f=>f.segmentModifiers??[])].some(m=>m.enabled&&m.type==='spring'))))throw new Error('Bake state-machine/stateful spring inputs to authored keys before using automatic strands.')
  }catch(error){return {overrides:base,fixed,poses,issues:owners.map(l=>({ownerId:l.id,message:String(error)}))}}
  for(const owner of owners)try{
    const sample=(t:number)=>{const value=strandSamples.get(scene,t,authored).get(owner.id);if(!value)throw new Error('Missing strand source sample.');if(value instanceof Error)throw value;return value}
    const source=sample(timeMs),live=strandSample(scene,owner,timeMs,base)
    const basisChanged=(['a','b','c','d','e','f'] as const).some(k=>Math.abs(source.parent[k]-live.parent[k])>1e-6)
    const colliderChanged=source.circles.some((c,i)=>Math.hypot(c.center.x-live.circles[i].center.x,c.center.y-live.circles[i].center.y)>1e-5||Math.abs(c.radius-live.circles[i].radius)>1e-6)
    if(Math.hypot(source.point.x-live.point.x,source.point.y-live.point.y)>1e-5||Math.abs(nearest(source.angle,live.angle)-live.angle)>1e-6||basisChanged||colliderChanged)throw new Error('Live root/collider motion differs from authored history. Commit/bake that motion to keys first.')
    const solved=solve(scene,owner,timeMs,sample),s=owner.strand2d!,inverse=solved.current.parent.invert(),parentAngle=Math.atan2(solved.current.parent.b,solved.current.parent.a)
    const next=new Map(result)
    s.nodes.forEach((id,i)=>{
      const node=scene.layers.find(l=>l.id===id)!,point=inverse.applyToPoint(solved.points[i]),last=Math.min(i,solved.angles.length-1)
      const offset=i<s.rest.length?s.rest[i].artOffsetDeg:s.tipArtOffsetDeg
      const angle=(solved.angles[last]-parentAngle-Math.atan2(s.rest[last].vector.y,s.rest[last].vector.x))/RAD+offset
      const prefix='layers.'+id+'.transform.'
      next.set(prefix+'x',point.x-getLayerValue(base,id,'transform.anchorX',node.transform.anchorX));next.set(prefix+'y',point.y-getLayerValue(base,id,'transform.anchorY',node.transform.anchorY));next.set(prefix+'rotationDeg',angle)
    })
    result=next;s.nodes.forEach(id=>fixed.add(id));poses.push({ownerId:owner.id,points:solved.points})
  }catch(error){issues.push({ownerId:owner.id,message:error instanceof Error?error.message:String(error)})}
  return {overrides:result,fixed,poses,issues}
}
