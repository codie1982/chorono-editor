'use client'

import { useEffect, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { DesktopMovieFile, MovieOptions, RecoveryInfo } from '@/lib/export/render/DesktopMovieFile'
import type { estimateMovie } from '@/lib/export/render/MovieEstimate'

const button='min-h-8 rounded border border-slate-600 px-2 hover:bg-slate-700 disabled:opacity-50'
const mib=(bytes:number)=>(bytes/1048576).toFixed(1)+' MiB'

/** Recovery belongs to the scene and visual settings. Discard obsolete reads
 * when the user switches jobs, including delayed thumbnail responses. */
function Recovery({host,sourceKey,busy,repair,select}:{host:DesktopMovieFile;sourceKey:string;busy:boolean
  repair?:number;select:(index?:number)=>void}) {
  const [info,setInfo]=useState<RecoveryInfo>()
  const [image,setImage]=useState('')
  const [error,setError]=useState('')
  const [confirm,setConfirm]=useState(false)
  useEffect(()=>{
    if(busy)return
    let active=true
    host.movieRecovery(sourceKey,'read').then(result=>{if(active)setInfo(result)},e=>{if(active)setError(String(e))})
    return ()=>{active=false}
  },[host,busy,sourceKey])
  useEffect(()=>{
    setImage('')
    if(repair===undefined||busy)return
    let active=true
    host.movieRecovery(sourceKey,'preview',repair).then(data=>{if(active)setImage(data)},()=>{if(active)setError('Frame preview unavailable.')})
    return ()=>{active=false}
  },[sourceKey,repair,busy,host])
  return <div className="grid gap-2 break-all text-slate-300">
    {info&&<span>{info.frames} saved · {mib(info.bytes)} · {info.path}</span>}
    {!!info?.frames&&<div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} onClick={()=>select(repair===undefined?0:undefined)}>
        {repair===undefined?'Inspect and repair':'Reuse verified frames'}</button>
      <button type="button" className={button} onClick={()=>{
        if(!confirm){setConfirm(true);return}
        host.movieRecovery(sourceKey,'clear').then(next=>{setInfo(next);select();setConfirm(false)},e=>setError(String(e)))
      }}>{confirm?'Confirm deletion of saved frames':'Clear saved frames'}</button>
      {confirm&&<button type="button" className={button} onClick={()=>setConfirm(false)}>Keep</button>}
      {repair!==undefined&&<>
        <ScrubInput fieldLabel="Rebuild from frame" value={repair+1} min={1} max={info.frames}
          step={1} integer resetValue={1} onChange={n=>select(n-1)}/>
        <span>Rebuild frame #{repair+1} and all following frames.</span>
        {image&&<img src={image} className="max-h-32 max-w-full object-contain" alt={'Saved frame '+(repair+1)}/>}
      </>}
    </div>}
    {error&&<span role="alert">{error}</span>}
  </div>
}

/** File methods share the same profile, clock and audio controls. Estimates
 * are measured only on request, without saving a sample to the destination. */
export function MovieFileFields({host,sourceKey,busy,method,change,repair,select,measure,estimate,disabled}:{
  host:DesktopMovieFile;sourceKey?:string;busy:boolean;method:MovieOptions['method']
  change:(method:MovieOptions['method'])=>void;repair?:number;select:(index?:number)=>void
  measure:()=>void;estimate?:ReturnType<typeof estimateMovie>;disabled:boolean
}) {
  return <div className="grid min-w-0 gap-2 text-xs text-slate-200">
    <label className="grid gap-1">Encoding method
      <select className="min-h-8 rounded border border-slate-600 bg-slate-900 px-2" value={method}
        onChange={e=>change(e.target.value as MovieOptions['method'])}>
        <option value="saved">Save frames first (recommended)</option>
        <option value="direct">Stream directly to video</option>
      </select>
    </label>
    {method==='direct'?<p className="text-amber-200">Frames are not saved separately. An interruption may require encoding the range again.</p>:
      <><p>Keep verified frames after delivery. Retry with the same visual settings to resume.</p>
        {sourceKey&&<Recovery key={sourceKey} {...{host,sourceKey,busy,repair,select}}/>}</>}
    <button type="button" className={button} disabled={disabled} onClick={measure}>Estimate with a short test</button>
    {estimate&&<div role="status" className="grid gap-1 tabular-nums">
      <p>Estimated {Math.ceil(estimate.minSeconds)}–{Math.ceil(estimate.maxSeconds)} s · file ~{mib(estimate.movieBytes)}</p>
      <p>Frames {Math.ceil(estimate.composeMs/1000)} s · encoder {Math.ceil(estimate.encodeMs/1000)} s · verification {Math.ceil(estimate.verifyMs/1000)} s</p>
      <p>Staging ~{mib(estimate.staging)} · total writes ~{mib(estimate.writeBytes)}</p>
      <p>Sampled editor peak {mib(estimate.peakBytes)} (excludes FFmpeg). Encoder time overlaps frames in direct mode. Excludes new 3D source renders.</p>
    </div>}
  </div>
}
