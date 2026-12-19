import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react'
import { ImageDocumentStore, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument/ImageDocumentStore'
import { newImageDocument,imageId } from '@/lib/asset/imageDocument/operations'
import type { ImagePoint,ImageStroke } from '@/lib/asset/imageDocument/types'
import { faceTexel,paintFaceMask } from '@/lib/model3d/material/faceMaskPaint'
import { ModelNumber } from '../ModelNumber'

/** An isolated Image Editor document for the selected mask. The weak cache holds
 * only packed bits for reachable undo states. The material owns Apply/Cancel. */
export function FaceMaskPainter({size,mask,area,onChange,restricted}:{restricted?:boolean;size:number;mask:string;area?:string;onChange:(bits:string)=>void}) {
  const [store]=useState(()=>new ImageDocumentStore(newImageDocument(size,size,'Face shadow mask')))
  const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot)
  const history=useRef(new WeakMap<ImageDocumentSnapshot,string>())
  const canvas=useRef<HTMLCanvasElement>(null)
  const active=useRef<{id:number;points:ImagePoint[]}>()
  const [brush,setBrush]=useState(Math.max(2,size/32))
  const [lock,setLock]=useState(false)
  const [erase,setErase]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{store.start();return ()=>store.stop()},[store])
  /** Redraw the committed bits after a cancelled stroke or a rejected seed. */
  function redraw(){
    const ctx=canvas.current?.getContext('2d')
    if(!ctx)return
    const frame=ctx.createImageData(size,size)
    for(let i=0;i<size*size;i++){
      const v=faceTexel(mask,i)?255:0
      frame.data.set([v,v,area&&faceTexel(area,i)?Math.max(72,v):v,255],4*i)
    }
    ctx.putImageData(frame,0,0)
  }
  useEffect(redraw,[size,mask,snapshot,area])
  /** Immediate guide only. Image Editor coverage and island validation are
   * applied once on pointer-up so pointer events do not flood undo history. */
  function guide(a:ImagePoint,b:ImagePoint) {
    const ctx=canvas.current?.getContext('2d')
    if(!ctx)return
    ctx.save()
    ctx.lineCap='round'
    ctx.lineWidth=Math.max(1,brush*(b.pressure??1))
    ctx.strokeStyle=erase?'#f87171':'#38bdf8'
    ctx.beginPath()
    ctx.moveTo(a.x,a.y)
    ctx.lineTo(b.x,b.y)
    ctx.stroke()
    ctx.restore()
  }
  /** Releasing capture normally follows pointer-up and leaves the edit intact. */
  function cancel(id:number) {
    if(active.current?.id!==id)return
    active.current=undefined
    redraw()
  }
  /** Keep pointer positions in the same top-left pixel coordinates as PNG import. */
  function point(event:PointerEvent<HTMLCanvasElement>) {
    const r=event.currentTarget.getBoundingClientRect()
    const px=(n:number)=>Math.max(.5,Math.min(size-.5,n*size))
    return {x:px((event.clientX-r.left)/r.width),y:px((event.clientY-r.top)/r.height),
      pressure:event.pointerType==='pen'&&event.pressure?event.pressure:1}
  }
  /** One pointer gesture is one history operation. Errors keep the previous mask. */
  function finish(id:number) {
    const gesture=active.current
    if(!gesture || gesture.id!==id)return
    active.current=undefined
    const doc=snapshot.document
    const stroke:ImageStroke={id:imageId(),kind:'stroke',size:brush,opacity:1,hardness:1,flow:1,
      mode:erase?'erase':'paint',color:'#ffffff',points:gesture.points}
    try {
      const bits=paintFaceMask(size,mask,stroke,restricted||lock?area:undefined)
      history.current.set(snapshot,mask)
      store.edit({kind:'operation',operation:stroke,id:doc.layers[0].id,frame:doc.frames[0],mask:false})
      history.current.set(store.getSnapshot(),bits)
      onChange(bits)
      setError('')
    }catch(e){redraw();setError((e as Error).message)}
  }
  /** Restore both image history and the exact corresponding binary mask. */
  function restore(undo:boolean){
    if(undo)store.undo()
    else store.redo()
    const bits=history.current.get(store.getSnapshot())
    if(bits)onChange(bits)
    setError('')
  }
  return <div className="grid min-w-0 gap-2">
    <canvas ref={canvas} width={size} height={size} role="img" aria-label="Selected UV mask"
      className="mx-auto w-full max-w-[256px] cursor-crosshair touch-none border border-slate-500"
      onPointerDown={e=>{
        if(active.current || e.button!==0)return
        e.currentTarget.setPointerCapture(e.pointerId)
        const start=point(e)
        active.current={id:e.pointerId,points:[start]}
        guide(start,start)
      }}
      onPointerMove={e=>{
        const stroke=active.current
        if(stroke?.id!==e.pointerId || stroke.points.length>=4096)return
        const next=point(e)
        guide(stroke.points[stroke.points.length-1],next)
        stroke.points.push(next)
      }}
      onPointerCancel={e=>cancel(e.pointerId)}
      onLostPointerCapture={e=>cancel(e.pointerId)}
      onPointerUp={e=>finish(e.pointerId)}/>
    <ModelNumber label="Brush diameter" unit="px" min={1} max={size} step={1} integer resetValue={Math.max(2,size/32)} value={brush} onChange={setBrush}/>
    <div className="flex flex-wrap gap-2">
      {['Brush','Eraser'].map((name,i)=><button key={name} type="button" aria-pressed={erase===(i===1)}
        className="min-h-8 rounded border px-2 aria-pressed:border-sky-400 aria-pressed:bg-sky-900"
        onClick={()=>setErase(i===1)}>{name}</button>)}
      <button type="button" className="min-h-8 px-1 disabled:opacity-50" disabled={!store.canUndo} onClick={()=>restore(true)}>Undo stroke</button>
      <button type="button" className="min-h-8 px-1 disabled:opacity-50" disabled={!store.canRedo} onClick={()=>restore(false)}>Redo</button>
    </div>
    {area&&!restricted&&<label><input type="checkbox" checked={lock} onChange={e=>setLock(e.target.checked)}/> Limit to starting face island</label>}
    {error&&<p role="alert">{error}</p>}
  </div>
}
