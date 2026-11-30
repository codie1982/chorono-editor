'use client'
import { useEffect,useRef,useState } from 'react'
import type { ChronoScene,Layer } from '@/lib/types'
import { newSurfaceInk2D,surfaceInkStamps,type SurfaceInkEdit } from '@/lib/animation/surfaceInk2d'
import { drawSurfaceInkMask } from '@/lib/render/surfaceInk2d/SurfaceInkRenderer'

const control='rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-sky-300 disabled:opacity-40'
/** Receiver-owned appearance and coverage preview. Form drafts commit only on
 * Apply; timed erase/reset are native commands and preserve earlier frames. */
export function SurfaceInkControls({layer,scene,timeMs,disabled,apply}:{layer:Layer;scene:ChronoScene;timeMs:number;disabled:boolean;apply:(edit:SurfaceInkEdit)=>void}){
  const [draft,setDraft]=useState(layer.surfaceInk2d??newSurfaceInk2D()),canvas=useRef<HTMLCanvasElement>(null),[error,setError]=useState('')
  useEffect(()=>setDraft(layer.surfaceInk2d??newSurfaceInk2D()),[layer.surfaceInk2d])
  let stamps:ReturnType<typeof surfaceInkStamps>=[]
  try{stamps=surfaceInkStamps(scene,layer,timeMs)}catch{/* Native admission and preview provide the same diagnostic. */}
  useEffect(()=>{if(!canvas.current)return;const c=canvas.current.getContext('2d')!;c.clearRect(0,0,200,64)
    try{if(layer.contactSurface2d?.kind==='segment'){
      const {a,b}=layer.contactSurface2d,ink=layer.surfaceInk2d??draft,minX=Math.min(a.x,b.x)-ink.widthPx,minY=Math.min(a.y,b.y)-ink.heightPx,maxX=Math.max(a.x,b.x)+ink.widthPx,maxY=Math.max(a.y,b.y)+ink.heightPx
      const scale=Math.min(200/(maxX-minX),64/Math.max(1,maxY-minY));c.save();try{c.translate(0,(64-(maxY-minY)*scale)/2);c.scale(scale,scale);c.translate(-minX,-minY);drawSurfaceInkMask(c,scene,layer,timeMs)}finally{c.restore()}}
      setError('')
    }catch(cause){setError(String(cause))}
  },[scene,layer,timeMs,draft])
  if(!layer.contactSurface2d)return null
  const field=(key:'widthPx'|'heightPx'|'normalOffsetPx'|'angleDeg'|'fadeMs'|'strength',label:string,min:number,max:number,step=1)=><label className="flex items-center justify-between gap-2">{label}<input className={control+' w-24'} aria-label={label} type="number" min={min} max={max} step={step} value={draft[key]} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})}/></label>
  return <section aria-label="Dynamic footprint coverage" className="space-y-2 border-t border-slate-700 pt-3"><h3 className="font-semibold">Dynamic footprints</h3>
    <p className="text-slate-400">One coverage stamp per planted stance. The mask belongs to this receiver; shared image sources stay unchanged.</p>
    <fieldset disabled={disabled} className="space-y-2"><label className="flex gap-2"><input aria-label="Enable footprint coverage" type="checkbox" checked={draft.enabled} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>Enabled</label>
    <label className="flex items-center justify-between">Trace color<input aria-label="Footprint color" type="color" value={draft.color} onChange={e=>setDraft({...draft,color:e.target.value})}/></label>
    <label className="flex items-center justify-between">Shape<select aria-label="Footprint shape" className={control} value={draft.shape} onChange={e=>setDraft({...draft,shape:e.target.value as typeof draft.shape})}><option value="sole">Sole</option><option value="ellipse">Ellipse</option></select></label>
    {field('strength','Coverage strength',0,1,.05)}{field('widthPx','Footprint width (px)',.1,2048)}{field('heightPx','Footprint height (px)',.1,2048)}{field('normalOffsetPx','Footprint normal offset (px)',-10000,10000)}{field('angleDeg','Footprint angle (deg)',-36000,36000)}{field('fadeMs','Footprint fade (ms; 0 persistent)',0,86400000)}
    <button className={control} onClick={()=>{const {version,resetTimesMs,erasures,...patch}=draft;void version;void resetTimesMs;void erasures;apply({kind:'configure',patch})}}>{layer.surfaceInk2d?'Apply footprint settings':'Enable dynamic footprints'}</button>
    {layer.surfaceInk2d&&<><canvas ref={canvas} width={200} height={64} aria-label="Footprint coverage mask" className="w-full rounded bg-black"/><p role="status">{stamps.length} visible footprints at {Math.round(timeMs)} ms</p>
    <div className="flex flex-wrap gap-2"><button className={control} onClick={()=>apply({kind:'reset',timeMs})}>Reset traces at playhead</button><button className={control} disabled={!stamps.length} onClick={()=>{const last=stamps.at(-1)!;apply({kind:'erase',timeMs,footId:last.footId,stepId:last.stepId})}}>Erase last footprint</button></div>
    {layer.surfaceInk2d.resetTimesMs.map(t=><p key={t}>Reset at {t} ms <button className={control} onClick={()=>apply({kind:'removeReset',timeMs:t})}>Remove reset</button></p>)}
    <button className={control} onClick={()=>apply({kind:'clear'})}>Remove footprint coverage</button></>}
    {error&&<p role="alert" className="text-amber-200">{error}</p>}</fieldset>
  </section>
}
