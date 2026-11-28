import type { ChronoScene,Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { LayerIndex } from '../../scene/LayerIndex'
import { createEvaluatedWorldMatrixResolver } from '../../geometry/evaluatedWorldMatrix'
import { Matrix2D } from '../../geometry/Matrix2D'
import { readJoint } from '../pose'
import { supportsPivotLink } from '../frame'
import { contactQueryScene,evaluateFootContacts } from './frame'
import { contactSurfaceHit,contactSurfacePoint,contactSurfaceSegment } from './surface'
import { assertSceneContacts } from './validation'
import type { ContactSurface2D,FootContact2D,FootPlant2D } from './types'

export type FootContactEdit =
  | {kind:'surface';surface?:ContactSurface2D}
  | {kind:'configure';soleOffset:{x:number;y:number};align:boolean;pelvis?:FootContact2D['pelvis']}
  | {kind:'plant';surfaceId:string;holdMs:number;approachMs:number;departMs:number;snapDistancePx:number}
  | {kind:'removePlant';stepId:string}
  | {kind:'patchPlant';stepId:string;patch:Partial<Pick<FootPlant2D,'plantMs'|'releaseMs'|'approachMs'|'departMs'|'rotationOffsetDeg'>>}
  | {kind:'clearFoot'}

/** Prepare one atomic native contact source edit from an exact displayed frame.
 * Plant samples the sole against the explicitly selected support at timeMs;
 * redo retains its receiver coordinate and stable step ID. Locks, phase overlap,
 * stale layer arrays and unsupported feedback fail before scene publication.
 * No keyframes, DOM/GPU handles or dense per-frame data are written. */
export function makeFootContactCommand(scene:ChronoScene,id:string,action:FootContactEdit,timeMs:number,frame:{overrides:OverrideMap;rigSourceOverrides?:OverrideMap}):EditorCommand {
  const index=new LayerIndex(scene.layers),layer=index.get(id)
  if(!layer)throw new Error('Select an existing contact layer.')
  if(Array.from(index.ancestorIds([id])).some(key=>index.get(key)?.locked||index.get(key)?.frozen))throw new Error('Unlock the contact layer and its groups first.')
  let config:FootContact2D=layer.footContact2d??{version:1,soleOffset:{x:0,y:0},align:true,plants:[]}
  let replacement:Layer=layer,layers=scene.layers
  if(action.kind==='surface'){
    if(!supportsPivotLink(layer)||layer.pivotLink2d||layer.twoBoneIK2d||layer.footContact2d)throw new Error('Choose an independent planar support layer.')
    replacement={...layer,contactSurface2d:action.surface,...(!action.surface?{surfaceInk2d:undefined}:{})}
    if(!action.surface)layers=layers.map(l=>l.footContact2d?{...l,footContact2d:{...l.footContact2d,plants:l.footContact2d.plants.filter(p=>p.surfaceId!==id)}}:l)
  }else{
    if(!supportsPivotLink(layer)||layer.pivotLink2d||layer.twoBoneIK2d||layer.contactSurface2d)throw new Error('Use an independent foot artwork/IK target or sprite locator, separate from the receiver.')
    if(action.kind==='configure'){
      if(action.pelvis){const driver=index.get(action.pelvis.layerId),upper=scene.layers.find(l=>l.twoBoneIK2d?.targetId===id)
        if(!driver||driver.pivotLink2d||driver.twoBoneIK2d||!upper||upper.pivotLink2d?.driverId!==driver.id||driver.parentId!==upper.parentId||upper.parentId!==layer.parentId)throw new Error('Pelvis must be the free sibling pivot driving this IK upper segment.')}
      config={...config,soleOffset:action.soleOffset,align:action.align,pelvis:action.pelvis}
    }else if(action.kind==='plant'){
      if(![timeMs,action.holdMs,action.approachMs,action.departMs,action.snapDistancePx].every(Number.isFinite)||action.holdMs<=0||action.snapDistancePx<0||action.snapDistancePx>10000)throw new Error('Use finite stance durations and a 0–10000 px snap distance.')
      const query=contactQueryScene(scene,frame.overrides),receiver=query.layers.find(l=>l.id===action.surfaceId)
      if(!receiver)throw new Error('Select a contact support layer.')
      const world=createEvaluatedWorldMatrixResolver(query,timeMs,frame.overrides),materialized=query.layers.find(l=>l.id===id)!
      const sole=world(materialized).applyToPoint({x:materialized.transform.anchorX+config.soleOffset.x,y:materialized.transform.anchorY+config.soleOffset.y})
      const segment=contactSurfaceSegment(query,receiver,timeMs,frame.overrides),surfaceT=contactSurfaceHit(segment,sole,action.snapDistancePx),sample=contactSurfacePoint(segment,surfaceT)
      const parent=layer.parentId?query.layers.find(l=>l.id===layer.parentId):undefined,inverse=(parent?world(parent):Matrix2D.identity()).invert(),tangent=inverse.applyToVector(sample.tangent)
      const pose=readJoint(layer,frame.overrides)
      config={...config,plants:[...config.plants,{id:'step_'+crypto.randomUUID(),surfaceId:receiver.id,surfaceT,plantMs:timeMs,releaseMs:timeMs+action.holdMs,approachMs:action.approachMs,departMs:action.departMs,rotationOffsetDeg:pose.angle-Math.atan2(tangent.y,tangent.x)*180/Math.PI}]}
    }else if(action.kind==='removePlant'||action.kind==='patchPlant'){
      if(!config.plants.some(p=>p.id===action.stepId))throw new Error('Stance no longer exists.')
      config={...config,plants:action.kind==='removePlant'?config.plants.filter(p=>p.id!==action.stepId):config.plants.map(p=>p.id===action.stepId?{...p,...action.patch}:p)}
    }
    replacement={...layer,footContact2d:action.kind==='clearFoot'?undefined:config}
  }
  layers=layers.map(l=>l.id===id?replacement:l)
  const next={...scene,layers};assertSceneContacts(next)
  if(action.kind==='surface'&&action.surface){const query=contactQueryScene(next,frame.overrides);contactSurfaceSegment(query,query.layers.find(l=>l.id===id)!,timeMs,frame.overrides)}
  if(action.kind==='plant'){
    const result=evaluateFootContacts(next,timeMs,frame.rigSourceOverrides??frame.overrides,frame.overrides)
    const issue=result.issues.find(p=>p.footId===id);if(issue)throw new Error(issue.message)
  }
  return {label:'Edit 2D foot contact',execute:current=>{if(current.layers!==scene.layers)throw new Error('Layers changed. Sample contact again.');return {...current,layers}},undo:current=>({...current,layers:scene.layers})}
}
