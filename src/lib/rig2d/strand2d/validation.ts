import type { ChronoScene,Layer } from '../../types'
import { supportsPivotLink,hasInvalidPivotLink } from '../frame'
import { contactDrivenIds } from '../contact2d/dependencies'
import type { Strand2D } from './types'
const n=(v:unknown,a:number,b:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b
const id=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=128
const point=(v:{x:number;y:number}|undefined)=>!!v&&n(v.x,-1e6,1e6)&&n(v.y,-1e6,1e6)
/** Bounded serializable recipe admission; geometry/animated scale is checked at
 * sampled frames. Missing relationships stay repairable after deletion/import. */
export function assertStrand2D(v:Strand2D):void{
  if(!v||v.version!==1||typeof v.enabled!=='boolean'||!Array.isArray(v.nodes)||v.nodes.length<2||v.nodes.length>16||!v.nodes.every(id)||new Set(v.nodes).size!==v.nodes.length||!Array.isArray(v.rest)||v.rest.length!==v.nodes.length-1||!v.rest.every(r=>r&&point(r.vector)&&Math.hypot(r.vector.x,r.vector.y)>1e-4&&n(r.artOffsetDeg,-36000,36000))||!n(v.tipArtOffsetDeg,-36000,36000)||!n(v.frequencyHz,1,8)||!n(v.dampingRatio,.5,1.5)||!n(v.tipFlexibility,0,2)||!n(v.maxAngleDeg,0,170)||!n(v.inertia,0,2)||!n(v.radiusPx,0,1000)||!v.wind||!n(v.wind.x,-1e5,1e5)||!n(v.wind.y,-1e5,1e5)||!n(v.wind.gust,0,1)||!n(v.wind.frequencyHz,0,10)||!Number.isSafeInteger(v.wind.seed)||!n(v.wind.startMs,0,86400000)||!n(v.wind.endMs,v.wind.startMs,86400000)||!Array.isArray(v.colliders)||v.colliders.length>8||!v.colliders.every(c=>c&&id(c.layerId)&&point(c.center)&&n(c.radiusPx,.1,10000)))throw new Error('Invalid or oversized spring strand recipe.')
}
/** Validate ownership/dependency boundaries. Enabled chains cannot share bones,
 * drive IK/contact/supports, or collide with their own driven descendants. */
export function assertSceneStrands(scene:Pick<ChronoScene,'layers'>):void{
  const owned=new Set<string>(),allDriven=new Set<string>();let count=0
  for(const owner of scene.layers)if(owner.strand2d?.enabled){assertStrand2D(owner.strand2d);for(const id of owner.strand2d.nodes)for(const dep of Array.from(contactDrivenIds(scene.layers,id)))allDriven.add(dep)}
  for(const owner of scene.layers){const s=owner.strand2d;if(!s)continue;assertStrand2D(s)
    if(s.nodes[0]!==owner.id)throw new Error('Strand owner must be its first bone.')
    if(!s.enabled)continue;if(++count>8)throw new Error('At most eight live spring strands per scene.')
    const driven=new Set<string>();for(const key of s.nodes)for(const dep of Array.from(contactDrivenIds(scene.layers,key)))driven.add(dep)
    const nodes=s.nodes.map(key=>scene.layers.find(l=>l.id===key))
    for(const node of nodes){if(!node)continue
      if(owned.has(node.id)||!supportsPivotLink(node)||hasInvalidPivotLink(scene.layers,node.id)||node.parentId!==owner.parentId||node.mesh2d?.skin||node.footContact2d||node.contactSurface2d||node.twoBoneIK2d||scene.layers.some(l=>l.twoBoneIK2d&&(l.twoBoneIK2d.targetId===node.id||l.twoBoneIK2d.lowerId===node.id)))throw new Error('Strands require exclusive unskinned sibling bones outside IK/contact ownership.')
      owned.add(node.id)
    }
    if(owner.parentId&&driven.has(owner.parentId))throw new Error('A strand cannot drive its own parent.')
    if(scene.layers.some(l=>driven.has(l.id)&&(l.contactSurface2d||l.twoBoneIK2d||l.footContact2d||l.strand2d?.enabled&&l.id!==owner.id))||s.colliders.some(c=>allDriven.has(c.layerId)))throw new Error('Strand-driven supports/colliders create feedback. Use independent planar colliders.')
    const rootDriver=owner.pivotLink2d?.driverId
    if(rootDriver&&s.nodes.slice(1).includes(rootDriver))throw new Error('Strand root cannot follow its own tip.')
    for(let i=1;i<nodes.length;i++)if(nodes[i]?.pivotLink2d&&nodes[i]!.pivotLink2d!.driverId!==s.nodes[i-1])throw new Error('Driven strand links must follow the preceding bone.')
  }
}
/** Remove the controller when a required bone is deleted; optional deleted
 * colliders are removed alone. Source poses and skin's own repair policy stay. */
export function pruneStrand(layer:Layer,deleted:ReadonlySet<string>):Layer{
  const s=layer.strand2d;if(!s)return layer
  if(s.nodes.some(key=>deleted.has(key)))return {...layer,strand2d:undefined}
  if(s.colliders.some(c=>deleted.has(c.layerId)))return {...layer,strand2d:{...s,colliders:s.colliders.filter(c=>!deleted.has(c.layerId))}}
  return layer
}
