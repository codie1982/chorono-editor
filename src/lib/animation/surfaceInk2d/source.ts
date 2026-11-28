import type { Layer,ChronoScene } from '../../types'
import type { SurfaceInk2D,SurfaceInkStamp } from './types'
import { contactSurfacePoint } from '../../rig2d/contact2d'

/** Default is persistent dark shoe coverage. Ownership is per receiver layer;
 * sharing the underlying image/material never shares the contact mask. */
export function newSurfaceInk2D():SurfaceInk2D{return {version:1,enabled:true,color:'#34251d',strength:.8,widthPx:28,heightPx:8,normalOffsetPx:4,angleDeg:0,shape:'sole',fadeMs:0,resetTimesMs:[],erasures:[]}}
/** Admit bounded plain source. Erase/reset markers are composition ms and are
 * replayed only at/after their own time, preserving historical random seeks. */
export function assertSurfaceInk2D(value:unknown):asserts value is SurfaceInk2D{
  const v=value as SurfaceInk2D,finite=(n:unknown,min:number,max:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max
  if(!v||v.version!==1||typeof v.enabled!=='boolean'||!/^#[0-9a-f]{6}$/i.test(v.color)||!finite(v.strength,0,1)||!finite(v.widthPx,.1,2048)||!finite(v.heightPx,.1,2048)||!finite(v.normalOffsetPx,-10000,10000)||!finite(v.angleDeg,-36000,36000)||!['ellipse','sole'].includes(v.shape)||!finite(v.fadeMs,0,86400000)||!Array.isArray(v.resetTimesMs)||v.resetTimesMs.length>256||!v.resetTimesMs.every(t=>finite(t,0,86400000))||new Set(v.resetTimesMs).size!==v.resetTimesMs.length||!Array.isArray(v.erasures)||v.erasures.length>2048||!v.erasures.every(e=>e&&finite(e.timeMs,0,86400000)&&typeof e.footId==='string'&&e.footId.length>0&&e.footId.length<=128&&typeof e.stepId==='string'&&e.stepId.length>0&&e.stepId.length<=128))throw new Error('Invalid or oversized surface coverage recipe.')
}
/** Explicit planar capability. Deforming-mesh UV transport belongs to D2;
 * accepting a skinned/deformation-clip receiver here would slide its stains. */
export function assertSurfaceInkReceiver(layer:Layer):void{
  if(!layer.surfaceInk2d)return
  assertSurfaceInk2D(layer.surfaceInk2d)
  if(!['shape','image','mesh2d','path','spline','group','frameSequence'].includes(layer.type)||layer.contactSurface2d?.kind!=='segment'||layer.instanceOf||layer.mesh2d?.skin||layer.mesh2d?.deformation||layer.modifierStack?.modifiers.some(e=>e.enabled))throw new Error('Surface traces require an independent planar segment receiver without live mesh deformation. UV-carried deformed ink needs the D2 adapter.')
}
/** Deterministic coverage events at one time. Stable foot+step identity makes a
 * standing foot one stamp for its entire stance. Released feet leave their mark;
 * approaching/airborne feet produce none. Current receiver-local anchors make
 * all previous marks follow a moving platform without duplicating geometry.
 * No scene mutation, historical frame evaluation, event queue or pixel cache. */
export function surfaceInkStamps(scene:Pick<ChronoScene,'layers'>,receiver:Layer,timeMs:number):SurfaceInkStamp[]{
  const ink=receiver.surfaceInk2d;if(!ink?.enabled||!ink.strength)return []
  assertSurfaceInkReceiver(receiver)
  if(!Number.isFinite(timeMs))throw new Error('Trace time must be finite composition milliseconds.')
  const guide=receiver.contactSurface2d!;if(guide.kind!=='segment')return []
  const length=Math.hypot(guide.b.x-guide.a.x,guide.b.y-guide.a.y)
  if(length<1e-6)throw new Error('Trace support guide is degenerate.')
  const reset=ink.resetTimesMs.reduce((last,t)=>t<=timeMs?Math.max(last,t):last,-Infinity)
  const erased=new Map<string,number>()
  for(const e of ink.erasures)if(e.timeMs<=timeMs){const key=JSON.stringify([e.footId,e.stepId]);erased.set(key,Math.max(erased.get(key)??-Infinity,e.timeMs))}
  const stamps:SurfaceInkStamp[]=[]
  for(const foot of scene.layers)for(const plant of foot.footContact2d?.plants??[]){
    if(plant.surfaceId!==receiver.id||plant.plantMs>timeMs||plant.plantMs<reset||(erased.get(JSON.stringify([foot.id,plant.id]))??-Infinity)>=plant.plantMs)continue
    const alpha=ink.strength*(ink.fadeMs?Math.max(0,1-(timeMs-plant.plantMs)/ink.fadeMs):1)
    if(!alpha)continue
    const sample=contactSurfacePoint([guide.a,guide.b],plant.surfaceT)
    stamps.push({footId:foot.id,stepId:plant.id,timeMs:plant.plantMs,x:sample.point.x-sample.tangent.y*ink.normalOffsetPx,y:sample.point.y+sample.tangent.x*ink.normalOffsetPx,rotationDeg:Math.atan2(sample.tangent.y,sample.tangent.x)*180/Math.PI+ink.angleDeg,alpha})
    if(stamps.length>2048)throw new Error('Surface coverage exceeds 2048 stamps.')
  }
  const compare=(a:string,b:string)=>a<b?-1:a>b?1:0
  return stamps.sort((a,b)=>a.timeMs-b.timeMs||compare(a.footId,b.footId)||compare(a.stepId,b.stepId))
}
/** Validate all coverage sources at source publication/portable parse. */
export function assertSceneSurfaceInk(scene:Pick<ChronoScene,'layers'>):void{for(const layer of scene.layers)if(layer.surfaceInk2d)assertSurfaceInkReceiver(layer)}
