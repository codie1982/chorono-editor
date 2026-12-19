'use client'
import { modelLimits } from '@/lib/resources/modelLimits'
import { editorResourceBudget, type ResourceReservation } from '@/lib/resources/budget'
import { useEffect, useRef, useState } from 'react'
import { defaultOptimize, type OptimizeTarget } from '@/lib/model3d/modeling/optimize/target'
import type { optimizeGlb } from '@/lib/model3d/modeling/optimize/dense'
import { ModelNumber } from './ModelNumber'

const button='rounded border border-slate-600 px-2 py-1 hover:bg-slate-700 disabled:opacity-50 focus-visible:outline-sky-300'

/** Shared topology controls. Count and percent are alternative target units. */
export function OptimizeFields({value,onChange,max}:{value:OptimizeTarget;onChange:(next:OptimizeTarget)=>void;max?:number}) {
  const count=value.mode==='count'
  return <>
    <label className="flex items-center justify-between">Keep
      <select className={button+' bg-slate-900'} value={value.mode}
        onChange={()=>onChange({...value,mode:count?'percent':'count',target:count?50:Math.min(max??26000,26000)})}>
        <option value="percent">Percentage</option><option value="count">Triangle count</option>
      </select>
    </label>
    <ModelNumber label={count?'Triangles':'Remaining'} value={value.target} unit={count?undefined:'%'} integer={count}
      step={1} min={count?1:.001} max={count?max:100} resetValue={count?Math.min(max??26000,26000):50}
      commitScrubOnRelease onChange={target=>onChange({...value,target})}/>
    <ModelNumber label="Relative error" value={value.error} step={.001} min={0} resetValue={defaultOptimize.error}
      commitScrubOnRelease onChange={error=>onChange({...value,error})}/>
  </>
}

type Result=Awaited<ReturnType<typeof optimizeGlb>>
/** One local import preview owns one disposable worker. Recomputing a LOD
 * always uses the original File. Only explicit acceptance adopts a new asset. */
export function OptimizeImport({file,signal,close,accept}:{file:File;signal:AbortSignal;close:()=>void;accept:(file:File)=>void}) {
  const [settings,setSettings]=useState<OptimizeTarget>(file.size>16*1024**2?{...defaultOptimize,mode:'count',target:26000}:defaultOptimize)
  const [limitColor,setLimitColor]=useState(false)
  const [result,setResult]=useState<Result>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const job=useRef<Worker|null>(null)
  const ticket=useRef<ResourceReservation|null>(null)
  /** Terminate the disposable worker before releasing its peak allocation. */
  const stop=()=>{
    job.current?.terminate()
    job.current=null
    ticket.current?.release()
    ticket.current=null
  }
  useEffect(()=>{
    signal.addEventListener('abort',stop)
    return ()=>{signal.removeEventListener('abort',stop);stop()}
  },[signal])
  const run=()=>{
    setError('')
    try {
      if (signal.aborted || job.current) return
      if (file.size>modelLimits.folderInput) throw Error('Source exceeds the current memory profile.')
      ticket.current=editorResourceBudget.reserve('scratch',file.size + modelLimits.folderDecoded)
      if (!ticket.current) throw Error('Insufficient free memory. Close unused assets and try again.')
      const worker=new Worker(new URL('../../../lib/model3d/modeling/optimize/optimize.worker.ts',import.meta.url))
      job.current=worker
      setBusy(true)
      const finish=(message:string,output?:Result)=>{
        if(signal.aborted || job.current!==worker) return
        stop()
        setBusy(false)
        setError(message)
        if(output) setResult(output)
      }
      worker.onmessage=({data})=>data.error?finish(data.error):finish('',data)
      worker.onerror=()=>finish('Could not start the Mesh Optimize worker.')
      worker.postMessage({file,tier:modelLimits.tier,settings:{...settings,...(limitColor&&{limitColor})},digest:result?.digest})
    } catch(e) { stop();setBusy(false);setError((e as Error).message) }
  }
  const report=result?.report
  return <section role="dialog" aria-label="Optimize and import GLB" onKeyDown={e=>{if(e.key==='Escape')close()}}
    className="fixed right-4 top-16 z-[110] grid max-h-[80vh] w-80 max-w-full gap-3 overflow-auto rounded-lg border border-slate-600 bg-slate-900 p-4 text-xs text-slate-100 shadow-xl">
    <h2 className="text-sm font-semibold">Mesh Optimize · GLB</h2>
    <p className="break-all">{file.name} · {(file.size/1048576).toFixed(1)} MiB</p>
    <p>Keep the original for higher detail. Each LOD uses the original bind pose. Textures keep their original size by default.</p>
    <fieldset disabled={busy} className="grid gap-2">
      <OptimizeFields value={settings} max={report?.before} onChange={v=>{setSettings(v);setResult(undefined);setError('')}}/>
      <label className="flex items-center gap-2"><input type="checkbox" checked={limitColor} onChange={e=>{setLimitColor(e.target.checked);setResult(undefined);setError('')}}/>Limit base color to 1024 px · PNG</label>
    </fieldset>
    <div role="status">{busy?'Optimizing locally…':report&&result?
      <>{report.before} → {report.after} triangles · {report.stop}<br/>Error {report.error.toPrecision(4)} · {(result.bytes.byteLength/1048576).toFixed(2)} MiB file · {(result.decoded/1048576).toFixed(1)} MiB decoded</>:null}</div>
    {error&&<p role="alert" className="text-amber-300">{error}</p>}
    <div className="flex justify-end gap-2">
      <button className={button} onClick={close}>Cancel</button>
      <button className={button} disabled={busy} onClick={run}>Preview LOD</button>
      <button className={button+' bg-blue-700'} disabled={!result||busy||!!error} onClick={()=>{
        if(result&&!signal.aborted) accept(new File([result.bytes],file.name.replace(/\.glb$/i,'')+'-LOD-'+result.report.after+'.glb',{type:'model/gltf-binary'}))
      }}>Import</button>
    </div>
  </section>
}
