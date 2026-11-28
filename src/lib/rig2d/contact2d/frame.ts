import type { ChronoScene,Layer } from '../../types'
import { getLayerValue,type OverrideMap } from '../../evaluator'
import { Matrix2D } from '../../geometry/Matrix2D'
import { wrapAngle180 } from '../../geometry/CoordinateSystem'
import { createEvaluatedWorldMatrixResolver } from '../../geometry/evaluatedWorldMatrix'
import { materializeRenderScene } from '../../render/materializeOverrides'
import { accumulatedDepth25D } from '../../depth25d/LayerDepth'
import { LayerIndex } from '../../scene/LayerIndex'
import { readJoint,rotate } from '../pose'
import { supportsPivotLink } from '../frame'
import { contactSurfacePoint,contactSurfaceSegment } from './surface'
import { assertFootContact } from './validation'
import { compensateContactPelvis } from './pelvis'
import { contactDrivenIds } from './dependencies'
import type { FootPlant2D,FootContactState,FootContactIssue } from './types'

/** Deterministic stance weight at composition time. Full contact is half-open;
 * approach/depart are cubic smoothstep and have zero slope at their endpoints.
 * No event dispatch, integration state, frame cache or source mutation. */
export function footPlantWeight(plant:FootPlant2D,timeMs:number):{weight:number;phase:FootContactState['phase']}|null {
  if(!Number.isFinite(timeMs))throw new Error('Contact time must be finite composition milliseconds.')
  if(timeMs<plant.plantMs-plant.approachMs||timeMs>=plant.releaseMs+plant.departMs)return null
  const smooth=(t:number)=>t*t*(3-2*t)
  if(timeMs<plant.plantMs)return {weight:smooth((timeMs-plant.plantMs+plant.approachMs)/plant.approachMs),phase:'approach'}
  if(timeMs<plant.releaseMs)return {weight:1,phase:'hold'}
  return plant.departMs?{weight:1-smooth((timeMs-plant.releaseMs)/plant.departMs),phase:'depart'}:null
}
/** Materialize current planar transforms/skin/modifiers once for support queries.
 * Explicitly excludes projective camera placement; ordinary source stays intact. */
export function contactQueryScene(scene:ChronoScene,overrides:OverrideMap):ChronoScene {
  const plane=scene.composition.depth25d?.enabled?{...scene,composition:{...scene.composition,depth25d:{...scene.composition.depth25d,enabled:false}}}:scene
  return materializeRenderScene(plane,overrides)
}
/** Write foot goals before a final existing IK solve. Receivers are evaluated
 * from the ordinary pre-contact pose; supports depending on these feet/pelvis
 * are rejected rather than creating a hidden feedback loop. Same-plane 2D and
 * parallel-depth cards are supported; tilted/mixed-depth spatial contact is an
 * explicit capability failure. All returned data is owned by this frame. */
export function evaluateFootContacts(scene:ChronoScene,timeMs:number,source:OverrideMap,posed:OverrideMap){
  const feet=scene.layers.filter(l=>l.footContact2d?.plants.some(p=>footPlantWeight(p,timeMs)))
  if(!feet.length)return {overrides:source,states:[] as FootContactState[],issues:[] as FootContactIssue[]}
  const query=contactQueryScene(scene,posed),index=new LayerIndex(query.layers),world=createEvaluatedWorldMatrixResolver(query,timeMs,posed,index)
  let result=source
  const states:FootContactState[]=[],issues:FootContactIssue[]=[],pelvis:{foot:Layer;max:number;weight:number;driverId:string}[]=[]
  for(const foot of feet){
    try{
      const config=foot.footContact2d!;assertFootContact(config)
      const active=config.plants.map(plant=>({plant,state:footPlantWeight(plant,timeMs)})).find(p=>p.state)
      if(!active)continue
      const {plant,state}=active,receiver=index.get(plant.surfaceId)
      if(!supportsPivotLink(foot)||foot.pivotLink2d||foot.twoBoneIK2d)throw new Error('Foot target must be an independent planar locator or artwork pivot.')
      if(!receiver)throw new Error('Foot support was removed.')
      const forbidden=contactDrivenIds(scene.layers,foot.id,config.pelvis?.layerId)
      let ancestor:Layer|undefined=receiver;const visited=new Set<string>()
      while(ancestor){if(forbidden.has(ancestor.id)||visited.has(ancestor.id))throw new Error('Foot support depends on its own character or has a cyclic hierarchy.');visited.add(ancestor.id);ancestor=ancestor.parentId?index.get(ancestor.parentId):undefined}
      if(receiver.mesh2d?.skin?.bones.some(b=>forbidden.has(b.layerId)))throw new Error('Support deformation depends on its contacting character.')
      ancestor=index.get(foot.id);visited.clear()
      while(ancestor){if(visited.has(ancestor.id)||visited.size>=128)throw new Error('Foot hierarchy is cyclic or too deep.');visited.add(ancestor.id);if(ancestor.depth25d?.tiltXDeg||ancestor.depth25d?.tiltYDeg)throw new Error('Foot contact requires un-tilted planar joints.');ancestor=ancestor.parentId?index.get(ancestor.parentId):undefined}
      if(Math.abs(accumulatedDepth25D(foot,index,posed)-accumulatedDepth25D(receiver,index,posed))>1e-6)throw new Error('Foot and support must be on the same depth plane.')
      const segment=contactSurfaceSegment(query,receiver,timeMs,posed),sample=contactSurfacePoint(segment,plant.surfaceT)
      const parent=foot.parentId?index.get(foot.parentId):undefined,parentMatrix=parent?world(parent):Matrix2D.identity(),inverse=parentMatrix.invert()
      const incoming=readJoint(foot,source),tangent=inverse.applyToVector(sample.tangent)
      const angle=config.align?Math.atan2(tangent.y,tangent.x)*180/Math.PI+plant.rotationOffsetDeg:incoming.angle
      const offset=rotate({x:config.soleOffset.x*incoming.sx,y:config.soleOffset.y*incoming.sy},angle),sole=inverse.applyToPoint(sample.point)
      const goal={x:sole.x-offset.x,y:sole.y-offset.y},weight=state!.weight
      if(result===source)result=new Map(source)
      const prefix=`layers.${foot.id}.transform.`
      result.set(prefix+'x',incoming.pivot.x+(goal.x-incoming.pivot.x)*weight-getLayerValue(source,foot.id,'transform.anchorX',foot.transform.anchorX))
      result.set(prefix+'y',incoming.pivot.y+(goal.y-incoming.pivot.y)*weight-getLayerValue(source,foot.id,'transform.anchorY',foot.transform.anchorY))
      result.set(prefix+'rotationDeg',incoming.angle+wrapAngle180(angle-incoming.angle)*weight)
      for(const upper of scene.layers.filter(l=>l.twoBoneIK2d?.targetId===foot.id)){const authored=getLayerValue(source,upper.id,'twoBoneIK2d.weight',upper.twoBoneIK2d!.weight??1);result.set(`layers.${upper.id}.twoBoneIK2d.weight`,Math.max(weight,Math.max(0,Math.min(1,authored))))}
      states.push({footId:foot.id,stepId:plant.id,surfaceId:receiver.id,surfaceT:plant.surfaceT,...state!,point:sample.point,tangent:sample.tangent,rotationDeg:angle})
      if(config.pelvis&&weight>0)pelvis.push({foot,max:config.pelvis.maxOffsetPx,weight,driverId:config.pelvis.layerId})
    }catch(error){issues.push({footId:foot.id,message:error instanceof Error?error.message:String(error)})}
  }
  return {overrides:compensateContactPelvis(scene.layers,result,posed,pelvis),states,issues}
}

/** Output admission at an already evaluated frame. It borrows final numeric
 * transforms only to verify supports/dependencies; the returned contact goals
 * are discarded, so neither timelines nor state machines are sampled again. */
export function assertFootContactOutput(scene:ChronoScene,timeMs:number,overrides:OverrideMap):void{
  const result=evaluateFootContacts(scene,timeMs,overrides,overrides)
  if(result.issues.length)throw new Error('Invalid foot contact: '+result.issues.map(p=>p.footId+': '+p.message).join('; '))
}
