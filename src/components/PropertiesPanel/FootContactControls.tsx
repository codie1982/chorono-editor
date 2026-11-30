'use client'
import { useEffect,useState } from 'react'
import type { ChronoScene,Layer } from '@/lib/types'
import type { PivotPicking } from '../rig2d/usePivotPicking'
import { supportsPivotLink } from '@/lib/rig2d/frame'
import { SurfaceInkControls } from './SurfaceInkControls'
import { FootStanceFields } from './FootStanceFields'
import { computeMesh2DLocalBounds } from '@/lib/geometry'

const control='rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-sky-300 disabled:opacity-40'
/** Contact authoring uses explicit composition-time stance markers and support
 * guides. Local form drafts are not source; every button publishes one native
 * Undo command using the displayed frame owned by PivotPicking. */
export function FootContactControls({layer,scene,picking}:{layer:Layer;scene:ChronoScene;picking:PivotPicking}){
  const foot=scene.layers.find(l=>l.id===layer.twoBoneIK2d?.targetId)??layer,source=foot.footContact2d
  const [receiver,setReceiver]=useState(''),[hold,setHold]=useState(500),[approach,setApproach]=useState(100),[depart,setDepart]=useState(100),[snap,setSnap]=useState(100)
  const [soleX,setSoleX]=useState(source?.soleOffset.x??0),[soleY,setSoleY]=useState(source?.soleOffset.y??0),[align,setAlign]=useState(source?.align??true),[pelvis,setPelvis]=useState(!!source?.pelvis),[maxPelvis,setMaxPelvis]=useState(source?.pelvis?.maxOffsetPx??30)
  const surface=layer.contactSurface2d,bounds=layer.mesh2d?computeMesh2DLocalBounds(layer.mesh2d.geometry):null
  const defaultA={x:bounds?.x??0,y:bounds?.y??0},defaultB={x:(bounds?.x??0)+(bounds?.width??layer.size?.width??100),y:bounds?.y??0}
  const [ax,setAx]=useState(surface?.kind==='segment'?surface.a.x:defaultA.x),[ay,setAy]=useState(surface?.kind==='segment'?surface.a.y:defaultA.y),[bx,setBx]=useState(surface?.kind==='segment'?surface.b.x:defaultB.x),[by,setBy]=useState(surface?.kind==='segment'?surface.b.y:defaultB.y)
  const [edgeA,setEdgeA]=useState(''),[edgeB,setEdgeB]=useState('')
  useEffect(()=>{setSoleX(source?.soleOffset.x??0);setSoleY(source?.soleOffset.y??0);setAlign(source?.align??true);setPelvis(!!source?.pelvis);setMaxPelvis(source?.pelvis?.maxOffsetPx??30)},[source])
  const disabled=picking.disabled||!!picking.pick,eligible=(l:Layer)=>supportsPivotLink(l)&&!l.pivotLink2d&&!l.twoBoneIK2d
  const owner=scene.layers.find(l=>l.twoBoneIK2d?.targetId===foot.id),driver=owner?.pivotLink2d&&scene.layers.find(l=>l.id===owner.pivotLink2d?.driverId)
  const number=(label:string,value:number,set:(value:number)=>void,min=-1e6,max=1e6)=><label className="flex items-center justify-between gap-2">{label}<input className={control+' w-24'} aria-label={label} type="number" min={min} max={max} value={value} onChange={e=>set(Number(e.target.value))}/></label>
  return <section aria-label="2D foot contact" className="space-y-3 border-t border-slate-700 pt-3">
    <h3 className="font-semibold">Foot contact · {foot.name}</h3>
    {picking.footContacts.filter(p=>p.footId===foot.id).map(p=><p role="status" key={p.stepId} className="text-sky-200">{p.phase} · {Math.round(p.weight*100)}% contact</p>)}
    {picking.contactIssues.filter(p=>p.footId===foot.id).map((p,i)=><p role="alert" key={i} className="text-amber-200">{p.message}</p>)}
    {eligible(foot)&&!foot.contactSurface2d&&<fieldset disabled={disabled} className="space-y-2">
      <p className="text-slate-400">Explicit stance times; sole offset is local pixels from the foot pivot. Surface motion is followed during the lock. A planted stance raises IK influence to its contact weight.</p>
      {number('Sole offset X',soleX,setSoleX)}{number('Sole offset Y',soleY,setSoleY)}
      <label className="flex gap-2"><input type="checkbox" checked={align} onChange={e=>setAlign(e.target.checked)}/>Align foot to support rotation</label>
      {driver&&<><label className="flex gap-2"><input type="checkbox" checked={pelvis} onChange={e=>setPelvis(e.target.checked)}/>Bounded pelvis Y · {driver.name}</label>{pelvis&&number('Maximum pelvis offset (px)',maxPelvis,setMaxPelvis,0,10000)}</>}
      <button className={control} onClick={()=>picking.contact(foot.id,{kind:'configure',soleOffset:{x:soleX,y:soleY},align,pelvis:pelvis&&driver?{layerId:driver.id,maxOffsetPx:maxPelvis}:undefined})}>Apply foot settings</button>
      <label className="flex items-center justify-between gap-2">Support<select className={control+' max-w-40'} aria-label="Foot contact support" value={receiver} onChange={e=>setReceiver(e.target.value)}><option value="">Choose support</option>{scene.layers.filter(l=>l.contactSurface2d&&l.id!==foot.id).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      {number('Hold duration (ms)',hold,setHold,1,86400000)}{number('Approach duration (ms)',approach,setApproach,0,86400000)}{number('Depart duration (ms)',depart,setDepart,0,86400000)}{number('Foot snap distance (px)',snap,setSnap,0,10000)}
      <button className={control} disabled={!receiver} onClick={()=>picking.contact(foot.id,{kind:'plant',surfaceId:receiver,holdMs:hold,approachMs:Math.min(approach,picking.timeMs),departMs:depart,snapDistancePx:snap})}>Plant foot at playhead</button>
      {source?.plants.map(plant=><div key={plant.id} className="flex items-center justify-between gap-2 rounded bg-slate-800 p-2"><div><FootStanceFields plant={plant} onChange={patch=>picking.contact(foot.id,{kind:'patchPlant',stepId:plant.id,patch})}/>{plant.plantMs}–{plant.releaseMs} ms · {scene.layers.find(l=>l.id===plant.surfaceId)?.name??'Missing support'}</div><button className={control} aria-label={'Remove stance '+plant.id} onClick={()=>picking.contact(foot.id,{kind:'removePlant',stepId:plant.id})}>Remove</button></div>)}
      {source&&<button className={control} onClick={()=>picking.contact(foot.id,{kind:'clearFoot'})}>Remove foot contacts</button>}
    </fieldset>}
    {eligible(layer)&&!layer.footContact2d&&<details className="space-y-2 rounded border border-slate-700 p-2"><summary>Contact support guide · {layer.name}</summary><fieldset disabled={disabled} className="mt-2 space-y-2">
      <p className="text-slate-400">Receiver-local support segment, not an automatic collider. Mesh edge IDs follow fixed-topology deformation.</p>
      {number('Support A X',ax,setAx)}{number('Support A Y',ay,setAy)}{number('Support B X',bx,setBx)}{number('Support B Y',by,setBy)}
      <button className={control} onClick={()=>picking.contact(layer.id,{kind:'surface',surface:{version:1,kind:'segment',a:{x:ax,y:ay},b:{x:bx,y:by}}})}>Apply support segment</button>
      {layer.mesh2d&&<><label>Edge vertex A<input className={control+' w-full'} aria-label="Support mesh vertex A" value={edgeA} onChange={e=>setEdgeA(e.target.value)}/></label><label>Edge vertex B<input className={control+' w-full'} aria-label="Support mesh vertex B" value={edgeB} onChange={e=>setEdgeB(e.target.value)}/></label><button className={control} onClick={()=>picking.contact(layer.id,{kind:'surface',surface:{version:1,kind:'meshEdge',topologyHash:layer.mesh2d!.geometry.topology.topologyHash,vertices:[edgeA,edgeB]}})}>Bind support mesh edge</button></>}
      {surface&&<button className={control} onClick={()=>picking.contact(layer.id,{kind:'surface'})}>Remove support and its stances</button>}
    </fieldset></details>}
    <SurfaceInkControls key={layer.id} layer={layer} scene={scene} timeMs={picking.timeMs} disabled={disabled} apply={action=>picking.ink(layer.id,action)}/>
  </section>
}
