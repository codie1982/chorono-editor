'use client'

import { useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import type { DesktopRenderJob } from '@/components/desktop/desktopRender'
import { deliveredPasses,passNames } from '@/lib/model3d/render/renderPasses'
import { checkSequence,type SequenceMask } from '@/lib/model3d/render/boxSequence/archive'
import { sequenceAssets,sequenceIndex,sequenceSource,type SequenceView } from '@/lib/model3d/render/boxSequence/manifest'
import type { Asset,Layer } from '@/lib/types'
import { boxCameras,savedSequenceView } from './modelBoxSequenceCommand'

const button='min-h-8 rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-700 disabled:opacity-50 focus-visible:outline-sky-300'

/** Disambiguate equal job names with an ID. Never silently switch back to an
 * unmasked output when a previously selected matte is removed. */
function SequenceChoice<T>({frames,fps,masks,disabled,choose}: {
  frames:number; fps:number; masks:{id:string; label:string; value:T}[]
  disabled?:boolean; choose(value?:T):void
}) {
  const [key,setKey]=useState('')
  const mask=masks.find(m=>m.id===key)
  return <>
    {(masks.length>0 || key) && <label className="grid min-w-0 gap-1">Sequence mask
      <SelectControl className="w-full" value={key} disabled={disabled} onChange={e=>setKey(e.target.value)}>
        <option value="">Original alpha</option>
        {key && !mask && <option value={key} disabled>Mask unavailable</option>}
        {masks.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
      </SelectControl>
    </label>}
    <button type="button" className={button} disabled={disabled || (!!key && !mask)}
      onClick={()=>choose(mask?.value)}>Use Sequence · {frames} frames · {fps} fps</button>
  </>
}

/** A still remains selectable even if the multi-frame source has expired.
 * Filter candidate masks by the same clock, camera and source checks as Apply. */
export function JobSequence({job,jobs,hash,layer,disabled,apply}:{
  job:DesktopRenderJob; jobs:DesktopRenderJob[]; hash:string; layer:Layer
  disabled?:boolean; apply(mask?:SequenceMask):void
}) {
  const cameras=boxCameras(layer)
  try { checkSequence(job,hash,cameras) }
  catch (error) { return <p className="text-amber-200">{error instanceof Error ? error.message : 'Sequence unavailable.'}</p> }
  const masks=jobs.flatMap(item=>{
    try {
      return deliveredPasses(item).flatMap(pass=>{
        if (pass!=='alpha' && pass!=='mask') return []
        const value:SequenceMask={job:item,pass}
        checkSequence(job,hash,cameras,value)
        return [{id:item.id+pass,label:passNames[pass]+' · '+(item.id===job.id?'This render':(item.name??'Render')+' · '+item.id.slice(0,8)),value}]
      })
    } catch { return [] }
  })
  return <SequenceChoice frames={job.frameCount} fps={job.fps} masks={masks} disabled={disabled} choose={apply} />
}

/** List project sequences even after reopening without the original queue.
 * Selecting a saved source reuses its stable ID and never reads desktop files. */
export function StoredSequence({asset,assets,layer,hash,disabled,commit}:{
  asset:Asset; assets:Asset[]; layer:Layer; hash:string; disabled?:boolean; commit(layer:Layer):void
}) {
  const [error,setError]=useState('')
  const m=asset.metadata!.modelSequence!
  const masks=assets.flatMap(item=>(item.metadata?.modelSequence?.passes??[]).flatMap(pass=>{
    if (pass!=='alpha' && pass!=='mask') return []
    const value={assetId:item.id,pass}
    try {
      sequenceAssets({kind:'sequence',assetId:asset.id,mask:value},assets)
      return [{id:item.id+pass,label:passNames[pass]+' · '+item.name+' · '+item.id.slice(-6),value}]
    } catch { return [] }
  }))
  const stale=m.sourceHash!==hash
  return <li className="grid min-w-0 gap-2 border-b border-slate-700 py-2">
    <span className="break-words">{asset.name} · Project</span>
    {stale ? <span className="text-amber-200">Source changed. Render again.</span>
      : <SequenceChoice frames={m.frameCount} fps={m.fps} masks={masks} disabled={disabled} choose={mask=>{
        try { commit(savedSequenceView(asset,layer,assets,hash,mask)); setError('') }
        catch (reason) { setError(reason instanceof Error?reason.message:'Cannot open sequence.') }
      }} />}
    {error && <p role="alert">{error}</p>}
  </li>
}

/** Read the same output ordinal as the canvas. A broken source still offers
 * Live Preview, so an unavailable external file cannot trap this panel. */
export function ActiveSequence({layer,view,assets,hash,timeMs,live}:{
  layer:Layer; view:SequenceView; assets:Asset[]; hash:string; timeMs:number; live(camera?:string):void
}) {
  let camera:string|undefined
  let description
  try {
    const {source,color}=sequenceAssets(view,assets)
    const index=sequenceIndex(source,layer,timeMs)
    const sample=sequenceSource(source,index)
    camera=sample.cameraId
    description=<>
      <span className="break-words">{color.name} · {view.mask ? passNames[view.mask.pass] : 'Original alpha'}</span>
      <span className="tabular-nums">Frame {index+1} / {source.frameCount} · {source.fps} fps</span>
      <span className="break-words">Camera {camera} · source frame {Math.round(sample.timeMs*source.fps/1000)}</span>
      {source.sourceHash!==hash && <span role="alert" className="text-amber-200">Source changed. Showing the saved sequence.</span>}
    </>
  } catch (error) {
    description=<span role="alert">{error instanceof Error?error.message:'Sequence unavailable.'}</span>
  }
  return <div aria-label="Current render sequence" className="grid min-w-0 gap-1">
    {description}
    <button className={button} type="button" onClick={()=>live(camera)}>Live Preview</button>
  </div>
}
