'use client'

import { useEffect, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import { acquireRasterImage, type RasterBackground } from '@/lib/export'
import type { FinalRenderProfile } from '@/lib/export/raster/RasterTarget'
import { useOutputOperation } from './hooks/useOutputOperation'

interface Props {
  scene: ChronoScene
  assets: AssetElementMap
  timeMs: number
  scale: number
  profile: FinalRenderProfile
  background: RasterBackground
  disabled: boolean
  videoMatte?:boolean
  documentSignal?: AbortSignal
}

/** Shows a retained PNG of the requested composition frame. Settings or source
 * edits mark it stale. Result URLs and pins live through reuse and are released
 * on replacement, document abort or unmount. Rendering uses final export itself. */
export function RenderPreview({scene,assets,timeMs,scale,profile,background,disabled,videoMatte,documentSignal}:Props) {
  const operation=useOutputOperation(documentSignal)
  const release=useRef<()=>void>()
  const [fit,setFit]=useState(true)
  const [error,setError]=useState('')
  const [frame,setFrame]=useState<{url:string;source:ChronoScene;key:string;kind:'viewport'|'final';width:number;height:number}|null>(null)
  const key=`${timeMs}:${scale}:${profile}:${JSON.stringify(background)}`

  useEffect(()=>{
    const close=()=>{release.current?.();release.current=undefined;setFrame(null)}
    documentSignal?.addEventListener('abort',close,{once:true})
    return ()=>{documentSignal?.removeEventListener('abort',close);release.current?.();release.current=undefined}
  },[documentSignal])

  /** Capture current settings; a later scene or settings change never relabels the result. */
  function capture(kind:'viewport'|'final') {
    setError('')
    void operation.run(signal=>acquireRasterImage(scene,assets,{
      format:'png',timeMs,scale:kind==='final'?scale:1,
      profile:kind==='final'?profile:undefined,background:kind==='final'?background:'scene',
    },{signal}),lease=>{
      const pin=lease.retain()
      try{
        const url=URL.createObjectURL(pin.value.blob)
        release.current?.()
        release.current=()=>{URL.revokeObjectURL(url);pin.release()}
        setFrame({url,source:scene,key,kind,width:pin.value.width,height:pin.value.height})
      }catch(error){pin.release();throw error}
    },setError)
  }

  const stale=frame&&(frame.source!==scene||frame.key!==key)
  const button='min-h-11 rounded border border-gray-600 px-2 text-xs text-gray-200 hover:bg-gray-700 focus-visible:outline focus-visible:outline-blue-400 disabled:opacity-50'
  return <section aria-label="Render Preview" className="mb-3 rounded-md border border-gray-700 p-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={disabled||operation.busy} onClick={()=>capture('viewport')}>Preview composition</button>
      <button type="button" className={button} disabled={disabled||operation.busy} onClick={()=>capture('final')}>Preview final</button>
      {frame&&<button type="button" className={button} aria-pressed={fit} onClick={()=>setFit(value=>!value)}>{fit?'View 100%':'Fit preview'}</button>}
      {operation.busy&&<button type="button" className={button} disabled={operation.cancelling} onClick={operation.cancel}>Cancel preview</button>}
    </div>
    <p role="status" className="mt-1 text-xs text-gray-300">{operation.busy?'Rendering preview…':frame?`${frame.kind==='final'?'Final':'Composition'} · ${frame.width} × ${frame.height}${stale?' · Settings or scene changed. Refresh to compare.':''}`:''}</p>
    {error&&<p role="alert" className="mt-1 text-xs text-red-300">{error}</p>}
    {frame&&<div className="mt-2 max-h-56 overflow-auto rounded bg-gray-950">
      {/* A Blob URL points to the already encoded frame. Preserve intrinsic pixel size at 100%. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={frame.url} style={videoMatte?{background:'black'}:undefined} alt={frame.kind==='final'?'Final output frame':'Composition frame'} width={frame.width} height={frame.height}
        className={fit?'mx-auto max-h-56 max-w-full object-contain':'max-w-none'} />
    </div>}
  </section>
}
