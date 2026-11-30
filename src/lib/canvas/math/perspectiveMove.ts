import type { ChronoScene, Layer, Transform } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { depth25DInspectionScene } from '../../depth25d/authoringView'
import { spatialFrame } from '../../render/depth25d/SpatialFrameAdapter'
import type { SpatialFrame } from '../../depth25d/SpatialFrame'
import { prepareTransformTargets } from './preparedTransforms'

export interface PerspectiveMoveTarget {
  id:string; originalLayer:Layer; transform:Readonly<Transform>; frame:SpatialFrame
}
/** Reuse selection/driver/lock admission on the unprojected source, then capture
 * the explicit spatial frame. No projective matrix masquerades as Matrix2D. */
export function preparePerspectiveMoveTargets(scene:ChronoScene,ids:readonly string[],timeMs:number,overrides?:OverrideMap,activeId?:string) {
  const values=overrides??evaluateSceneFrame(scene,timeMs).overrides
  const spatial=spatialFrame(scene,values,timeMs)
  if(!spatial)return {ok:false as const,reason:'Perspective camera is unavailable.'}
  const prepared=prepareTransformTargets(depth25DInspectionScene(scene,'flat2d'),ids,timeMs,values,{activeId})
  if(!prepared.ok)return prepared
  const targets:PerspectiveMoveTarget[]=prepared.targets.map(t=>({id:t.id,originalLayer:t.originalLayer,transform:t.transform,frame:spatial}))
  return {ok:true as const,targets,activeTarget:targets.find(t=>t.id===prepared.activeTarget.id)!}
}
/** Resolve a composition-screen delta for each root on its own parent plane.
 * Entire selection fails atomically if any ray has no finite visible hit. */
export function translatePerspectiveTargets(targets:readonly PerspectiveMoveTarget[],delta:{x:number;y:number}):Map<string,Transform> {
  const result=new Map<string,Transform>()
  for(const target of targets){
    const placement=target.frame.moveByScreen(target.originalLayer,delta)
    if(!placement||!Object.values(placement).every(Number.isFinite))throw new Error('The movement plane is edge-on or behind the camera. Adjust the camera or use Flat view.')
    result.set(target.id,{...target.transform,...placement})
  }
  return result
}
