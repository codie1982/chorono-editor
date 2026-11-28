import type { ChronoScene } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import { contactQueryScene,footPlantWeight,contactSurfaceSegment } from '@/lib/rig2d/contact2d'
/** Editor-only support guides and planted anchors in planar composition pixels.
 * Never paints into scene output and never evaluates a timeline/SM again. */
export function FootContactOverlay({scene,overrides,timeMs,selection,zoom}:{scene:ChronoScene;overrides:OverrideMap;timeMs:number;selection:ReadonlySet<string>;zoom:number}){
  const selected=scene.layers.filter(l=>selection.has(l.id)),receivers=new Set(selected.filter(l=>l.contactSurface2d).map(l=>l.id))
  for(const layer of selected){const foot=scene.layers.find(l=>l.id===layer.twoBoneIK2d?.targetId)??layer;for(const p of foot.footContact2d?.plants??[])if(footPlantWeight(p,timeMs))receivers.add(p.surfaceId)}
  if(!receivers.size)return null
  const query=contactQueryScene(scene,overrides),lines=Array.from(receivers).flatMap(id=>{const l=query.layers.find(p=>p.id===id);if(!l)return [];try{return [{id,points:contactSurfaceSegment(query,l,timeMs,overrides)}]}catch{return []}})
  return <svg aria-label="Foot contact supports" className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible">{lines.map(({id,points:[a,b]})=><g key={id}><line x1={a.x*zoom} y1={a.y*zoom} x2={b.x*zoom} y2={b.y*zoom} stroke="#22d3ee" strokeWidth={2} strokeDasharray="5 3"/><circle cx={a.x*zoom} cy={a.y*zoom} r={3} fill="#22d3ee"/><circle cx={b.x*zoom} cy={b.y*zoom} r={3} fill="#22d3ee"/></g>)}</svg>
}
