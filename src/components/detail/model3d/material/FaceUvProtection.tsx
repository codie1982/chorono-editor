'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { inspectFaceUv, type FaceUvSource, type FaceUvTriangle } from '@/lib/model3d/material/faceUvProtection'
import { faceTexel } from '@/lib/model3d/material/faceMaskPaint'
import type { ToonFace } from '@/lib/model3d/material/toonFace'
import { ModelNumber } from '../ModelNumber'

type Preview = Awaited<ReturnType<typeof inspectFaceUv>>
const button='min-h-9 rounded border border-slate-600 px-2 hover:bg-slate-700 focus-visible:outline-sky-300 disabled:opacity-50'

/** Show newly protected cells and existing eyes and lips in different tones.
 * The text counts are independent of color vision and CSS scaling. */
function ProtectionPreview({face,preview}:{face:ToonFace;preview:Preview}){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const ctx=ref.current?.getContext('2d')
    if(!ctx)return
    const image=ctx.createImageData(face.size,face.size)
    for(let i=0;i<face.size**2;i++){
      const color=faceTexel(face.protectMask,i)?[158,172,186]:faceTexel(preview.protectMask,i)
        ?[255,188,89]:faceTexel(preview.area,i)?[76,200,221]:[18,28,45]
      image.data.set([...color,255],4*i)
    }
    ctx.putImageData(image,0,0)
  },[face,preview])
  return <>
    <canvas ref={ref} width={face.size} height={face.size} aria-label="Proposed protection map"
      className="mx-auto w-full max-w-[256px] border border-slate-600" />
    <p role="status">Cyan · {preview.remaining} active cells. Gold · {preview.added} new protected cells. Gray · existing protection.</p>
    <p>{preview.shared} shared · {preview.unresolved} uncertain · {preview.invalid} degenerate or non-manifold faces</p>
    {(preview.folded>0 || preview.overlappingFaces>0) && <details>
      <summary className="cursor-pointer py-1 text-amber-200">
        {preview.folded} folded faces · {preview.overlappingFaces} overlapping faces
      </summary>
      <p>Overlapping pairs within islands · {preview.internalPairs}. Between islands · {preview.externalPairs}.</p>
      {preview.folded>0 && <p>{preview.foldedIslands} islands contain folds. Packing moves entire islands.
        Inspect local folds before unwrapping. Moving UVs requires remapping the texture and masks.</p>}
      <p>Protection edits the mask only. UV coordinates stay unchanged.</p>
    </details>}
    {preview.shared>0 && <p>Protection also removes face shading from shared cells.</p>}
    {!preview.remaining && <p role="alert">No active face cells would remain. Choose another island or separate the UVs.</p>}
  </>
}

/** Inspect an immutable imported slot on demand. A changed document, mask,
 * source binding, selection or unmount cancels the previous draft. Apply
 * edits only the private protection plane until the parent commits it. */
export function FaceUvProtection({source,face,onApply}:{source:FaceUvSource;face:ToonFace;onApply(bits:string,area:string):void}){
  const [rows,setRows]=useState<readonly FaceUvTriangle[]>()
  const [island,setIsland]=useState('')
  const [weight,setWeight]=useState(.3)
  const [preview,setPreview]=useState<Preview>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const active=useRef<AbortController|undefined>(undefined)
  const options=useMemo(()=>Array.from(new Set(rows?.map(f=>f.island))).sort(),[rows])
  const joint=rows?.some(f=>f.head!==undefined)
  /** Invalidate any asynchronous read before changing selection. */
  function cancel(){
    active.current?.abort()
    setBusy(false);setPreview(undefined);setError('')
  }
  useEffect(()=>{
    cancel();setRows(undefined);setIsland('')
    return ()=>active.current?.abort()
  },[source.revision,face])
  /** Load slot topology on the first request and analyze the chosen chart on the second. */
  async function analyze(){
    cancel()
    const request=new AbortController()
    active.current=request
    setBusy(true)
    try{
      if(!rows){
        const data=await source.read(face.headId,request.signal)
        request.signal.throwIfAborted()
        setRows(data)
        setIsland(data.some(f=>f.head!==undefined)?'':data[0].island)
      }else{
        const next=await inspectFaceUv(face,rows,island?{island}:{weight},request.signal)
        if(!request.signal.aborted)setPreview(next)
      }
    }catch(e){
      if(!request.signal.aborted)setError(e instanceof Error?e.message:'Cannot inspect the selected UVs.')
    }finally{if(!request.signal.aborted)setBusy(false)}
  }
  return <div className="grid min-w-0 gap-2 rounded border border-slate-600 p-2 text-xs">
    <strong>UV0 protection</strong>
    {busy && <span role="status">Inspecting UV0 triangles…</span>}
    {rows && <>
      <label>Face selection
        <select className="block min-h-9 w-full rounded bg-slate-800 p-1" value={island}
          onChange={e=>{cancel();setIsland(e.target.value)}}>
          {joint && <option value="">Head joint · all islands</option>}
          {options.map(id=><option key={id} value={id}>Island {id}</option>)}
        </select>
      </label>
      {!island && <ModelNumber layout="column" label="Minimum head weight" value={weight} min={0} max={.99} step={.01} resetValue={.3}
        onChange={v=>{cancel();setWeight(v)}}/>}
      <p>{options.length} islands · {rows.length} triangles. Separate imported indices stay separate.</p>
    </>}
    {error && <p role="alert">{error}</p>}
    {preview && <ProtectionPreview face={face} preview={preview}/>}
    <div className="flex flex-wrap gap-2">
      {preview ? <button type="button" className={button} disabled={!preview.remaining}
        onClick={()=>onApply(preview.protectMask,preview.area)}>Use protection</button>
        : <button type="button" className={button} disabled={busy} onClick={analyze}>{busy?'Analyzing…':rows?'Preview protection':'Find UV islands'}</button>}
      {(rows||busy)&&<button type="button" className={button} onClick={()=>{cancel();setRows(undefined)}}>Cancel preview</button>}
    </div>
  </div>
}
