import type { ChronoScene,Layer } from '../../types'
import type { ContactSurface2D,FootContact2D } from './types'
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const finite=(v:unknown,min=-1e6,max=1e6):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&!['__proto__','prototype','constructor'].includes(v)
const point=(v:unknown)=>object(v)&&finite(v.x)&&finite(v.y)
/** Validate serializable contact source only. Missing/stale endpoints remain
 * repairable source records; runtime resolves capabilities and reports issues.
 * Per-foot influence windows cannot overlap; global replay/source counts are bounded. */
export function assertContactSurface(value:unknown):asserts value is ContactSurface2D {
  if(!object(value)||value.version!==1)throw new Error('Invalid 2D contact surface version.')
  if(value.kind==='segment'&&point(value.a)&&point(value.b))return
  if(value.kind==='meshEdge'&&id(value.topologyHash)&&Array.isArray(value.vertices)&&value.vertices.length===2&&value.vertices.every(id)&&value.vertices[0]!==value.vertices[1])return
  throw new Error('Use a finite support segment or two distinct stable Mesh2D vertices.')
}
/** Validate phases and finite source values, without allocating dense samples. */
export function assertFootContact(value:unknown):asserts value is FootContact2D {
  if(!object(value)||value.version!==1||!point(value.soleOffset)||typeof value.align!=='boolean'||!Array.isArray(value.plants)||value.plants.length>256)throw new Error('Invalid 2D foot contact source.')
  const ids=new Set<string>(),windows:{start:number;end:number}[]=[]
  for(const p of value.plants){
    if(!object(p)||!id(p.id)||ids.has(p.id)||!id(p.surfaceId)||!finite(p.surfaceT,0,1)||!finite(p.plantMs,0,86400000)||!finite(p.releaseMs,0,86400000)||p.releaseMs<=p.plantMs||!finite(p.approachMs,0,p.plantMs)||!finite(p.departMs,0,86400000-p.releaseMs)||!finite(p.rotationOffsetDeg,-36000,36000))throw new Error('Invalid or duplicate foot stance. Use ordered finite composition times.')
    ids.add(p.id);windows.push({start:p.plantMs-p.approachMs,end:p.releaseMs+p.departMs})
  }
  windows.sort((a,b)=>a.start-b.start)
  if(windows.some((w,i)=>i>0&&w.start<windows[i-1].end))throw new Error('Foot stance approach/hold/release windows cannot overlap.')
  if(value.pelvis!==undefined&&(!object(value.pelvis)||!id(value.pelvis.layerId)||!finite(value.pelvis.maxOffsetPx,0,10000)))throw new Error('Use a pelvis pivot and finite bounded compensation.')
}
/** Source admission for native commands, scene parse and portable output. */
export function assertSceneContacts(scene:Pick<ChronoScene,'layers'>):void {
  let count=0;const pelvisBounds=new Map<string,number>()
  for(const layer of scene.layers){if(layer.contactSurface2d)assertContactSurface(layer.contactSurface2d);if(layer.footContact2d){assertFootContact(layer.footContact2d);count+=layer.footContact2d.plants.length;const p=layer.footContact2d.pelvis;if(p){const previous=pelvisBounds.get(p.layerId);if(previous!==undefined&&previous!==p.maxOffsetPx)throw new Error('Feet sharing a pelvis must use the same compensation bound.');pelvisBounds.set(p.layerId,p.maxOffsetPx)}}}
  if(count>2048)throw new Error('Scene exceeds 2048 foot stances.')
}
/** Delete only affected source links, retaining unrelated stance IDs/times. */
export function pruneFootContacts(layer:Layer,deleted:ReadonlySet<string>):Layer {
  const contact=layer.footContact2d;if(!contact)return layer
  const plants=contact.plants.filter(p=>!deleted.has(p.surfaceId)),pelvis=contact.pelvis&&!deleted.has(contact.pelvis.layerId)?contact.pelvis:undefined
  return plants.length===contact.plants.length&&pelvis===contact.pelvis?layer:{...layer,footContact2d:{...contact,plants,pelvis}}
}
