import type { ChronoScene,Layer } from '../../types'
import { getLayerValue,type OverrideMap } from '../../evaluator'
import { Matrix2D } from '../../geometry/Matrix2D'
import { createEvaluatedWorldMatrixResolver } from '../../geometry/evaluatedWorldMatrix'
import { readJoint } from '../pose'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { StrandCircle } from './collision'
export interface StrandSample {point:Vec2;angle:number;parent:Matrix2D;scale:number;circles:readonly StrandCircle[]}
const RAD=Math.PI/180
/** Admit a positive uniform planar basis for circle and angular physics.
 * Reflections, shear, anisotropic/singular scale and tilted cards require a
 * different metric/elliptic collision adapter, never a Vec2/Vec3 cast. */
function scaleOf(m:Matrix2D):number{
  const a=Math.hypot(m.a,m.b),b=Math.hypot(m.c,m.d)
  if(m.determinant()<=1e-9||Math.abs(a-b)>1e-6*Math.max(a,b)||Math.abs(m.a*m.c+m.b*m.d)>1e-6*a*b)throw new Error('Spring strands require positive uniform planar scale.')
  return a
}
/** Accumulate legacy layer Z, refusing tilted/cyclic/deep hierarchies. */
function plane(scene:ChronoScene,layer:Layer,frame:OverrideMap):number{
  let node:Layer|undefined=layer,z=0;const seen=new Set<string>()
  while(node){if(seen.has(node.id)||seen.size>=128)throw new Error('Invalid strand hierarchy.');seen.add(node.id)
    if(['tiltXDeg','tiltYDeg'].some(k=>Math.abs(getLayerValue(frame,node!.id,'depth25d.'+k,node!.depth25d?.[k as 'tiltXDeg'|'tiltYDeg']??0))>1e-8))throw new Error('Strands use an untilted 2D plane.')
    z+=getLayerValue(frame,node.id,'depth25d.z',node.depth25d?.z??0);node=node.parentId?scene.layers.find(l=>l.id===node!.parentId):undefined
  }
  return z
}
/** Borrow one no-secondary frame and extract only root/collider geometry. Bone
 * keys are owned by the controller; the root follows its existing authored rig.
 * Samples are composition-world px/radians, independent of inspection camera. */
export function strandSample(scene:ChronoScene,owner:Layer,time:number,frame:OverrideMap):StrandSample{
  const planar=scene.composition.depth25d?.enabled?{...scene,composition:{...scene.composition,depth25d:{...scene.composition.depth25d,enabled:false}}}:scene
  const world=createEvaluatedWorldMatrixResolver(planar,time,frame)
  const s=owner.strand2d!,parent=owner.parentId?scene.layers.find(l=>l.id===owner.parentId):undefined
  const basis=parent?world(parent):Matrix2D.identity(),scale=scaleOf(basis),root=readJoint(owner,frame),depth=plane(scene,owner,frame)
  for(const id of s.nodes){const bone=scene.layers.find(l=>l.id===id);if(!bone)throw new Error('Strand bone is missing. Rebind or remove this controller.');if(Math.abs(plane(scene,bone,frame)-depth)>1e-6)throw new Error('Strand bones must share one depth plane.')}
  let driver:Layer|undefined=owner
  const drivers=new Set<string>()
  while(driver?.pivotLink2d){
    if(drivers.has(driver.id)||drivers.size>=128)throw new Error('Invalid strand root driver chain.')
    drivers.add(driver.id);const driverId:string=driver.pivotLink2d.driverId;driver=scene.layers.find(l=>l.id===driverId)
    if(!driver||Math.abs(plane(scene,driver,frame)-depth)>1e-6)throw new Error('Strand root drivers must share its untilted depth plane.')
  }
  const circles=s.colliders.map(c=>{const layer=scene.layers.find(l=>l.id===c.layerId);if(!layer)throw new Error('Strand collider is missing.')
    if(Math.abs(plane(scene,layer,frame)-depth)>1e-6)throw new Error('Strand colliders must share the strand plane.')
    const matrix=world(layer),k=scaleOf(matrix)
    return {center:matrix.applyToPoint(c.center),radius:c.radiusPx*k+s.radiusPx*scale}
  })
  return {point:basis.applyToPoint(root.pivot),angle:root.angle*RAD+Math.atan2(basis.b,basis.a),parent:basis,scale,circles}
}
/** Bounded cache of PURE source samples, outside scene/Undo JSON. Only the
 * last queried immutable scene is cached, with a weak source reference and at
 * most 512 timestamps × eight roots / 64 circles. Switching documents/source
 * snapshots discards old samples, including when Undo retains that old scene.
 * Samples hold numbers/matrices/errors, never source layers, assets or GPU/DOM.
 * No timer; collection/shutdown cannot keep a document alive through this cache.
 * The callback evaluates authored clocks/defaults without secondary motion. */
class StrandSampleCache {
  private source?:WeakRef<ChronoScene>
  private readonly samples=new Map<number,ReadonlyMap<string,StrandSample|Error>>()
  get(scene:ChronoScene,time:number,evaluate:(time:number)=>OverrideMap):ReadonlyMap<string,StrandSample|Error>{
    if(this.source?.deref()!==scene){this.samples.clear();this.source=new WeakRef(scene)}
    const known=this.samples.get(time)
    if(known){this.samples.delete(time);this.samples.set(time,known);return known}
    const frame=evaluate(time),result=new Map<string,StrandSample|Error>()
    for(const owner of scene.layers)if(owner.strand2d?.enabled){
      try{result.set(owner.id,strandSample(scene,owner,time,frame))}
      catch(error){result.set(owner.id,error instanceof Error?error:new Error(String(error)))}
    }
    this.samples.set(time,result)
    while(this.samples.size>512)this.samples.delete(this.samples.keys().next().value!)
    return result
  }
}
export const strandSamples=new StrandSampleCache()
