import { useEffect,useRef,useState } from 'react'
import { ImageDocumentRenderer,ImageDocumentStore,editImageDocument,imageLayerMatrix,imageId,type ImageStroke,type ImagePoint,type ImageEdit,type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { renderSurfacePool } from '@/lib/render/resources/CanvasSurfacePool'
import styles from './imageEditor.module.css'
export interface ImageBrushSettings { size:number;opacity:number;flow:number;hardness:number;color:string }
export type ImageTool='brush'|'erase'|'move'|'pan'|'select'
interface Gesture { pointer:number; source:ImageDocumentSnapshot; frame:string; layer:string; mask:boolean; start:ImagePoint; matrix:Matrix2D; tool:ImageTool; stroke?:ImageStroke; delta?:{x:number;y:number}; scroll?:{x:number;y:number};client:{x:number;y:number} }
/** One pointer capture owns a transient recipe/move preview. Commit is one
 * source command on pointer-up; Escape/cancel/source changes discard it. Draw
 * is RAF-coalesced, independent of event frequency and ordinary scene history.
 * Native painting stays fixed-resolution; pan/zoom changes only CSS inspection. */
export function ImageCanvas({store,frame,selected,target,tool,brush,images,zoom,onZoom,onion,maskView,onBusy,onError,uvGuide,onComposite,disabled=false}:{store:ImageDocumentStore;frame:string;selected:string;target:'paint'|'mask';tool:ImageTool;brush:ImageBrushSettings;images:ReadonlyMap<string,CanvasImageSource>;zoom:number;onZoom:(n:number)=>void;onion:boolean;maskView:boolean;onBusy:(b:boolean)=>void;onError:(s:string)=>void;uvGuide?:string;onComposite?:(canvas:HTMLCanvasElement)=>void;disabled?:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null),viewport=useRef<HTMLDivElement>(null),gesture=useRef<Gesture|null>(null),raf=useRef<number|null>(null)
  const composite=useRef<HTMLCanvasElement|null>(null)
  const [selection,setSelection]=useState<{x:number;y:number;width:number;height:number}|null>(null)
  const [tick,setTick]=useState(0),document=store.getSnapshot().document
  useEffect(()=>{
    const view=viewport.current
    if(view)onZoom(Math.max(.125,Math.min(4,(view.clientWidth-96)/document.width,(view.clientHeight-96)/document.height)))
    setSelection(null)
  },[document.id])
  const redraw=()=>{if(raf.current===null)raf.current=requestAnimationFrame(()=>{raf.current=null;setTick(n=>n+1)})}
  const cancel=()=>{gesture.current=null;onBusy(false);redraw()}
  useEffect(()=>()=>{if(raf.current!==null)cancelAnimationFrame(raf.current)},[])
  useEffect(()=>{if(gesture.current&&(gesture.current.source!==store.getSnapshot()||gesture.current.frame!==frame))cancel()},[document,frame])
  const preview=():typeof document=>{
    const g=gesture.current;if(!g||g.tool==='pan')return document
    if(g.stroke)return editImageDocument(g.source.document,{kind:'operation',id:g.layer,frame:g.frame,mask:g.mask,operation:g.stroke})
    const change=moveEdit(g);return change?editImageDocument(g.source.document,change):document
  }
  useEffect(()=>{
    if(!canvas.current)return
    try{
      const doc=preview(),ctx=canvas.current.getContext('2d')!,renderer=new ImageDocumentRenderer()
      ctx.clearRect(0,0,doc.width,doc.height)
      if(onion&&!maskView){const at=doc.frames.indexOf(frame)
        for(const neighbor of [doc.frames[at-1],doc.frames[at+1]])if(neighbor){const surface=renderSurfacePool.acquire(doc.width,doc.height)
          try{surface.context.clearRect(0,0,doc.width,doc.height);renderer.render(surface.context,doc,neighbor,images);ctx.save();ctx.globalAlpha=.18;ctx.drawImage(surface.canvas,0,0);ctx.restore()}finally{surface.release()}}
      }
      const viewedMask = maskView && target === 'mask' ? selected : undefined
      renderer.render(ctx,doc,frame,images,viewedMask)
      if(onComposite){
        if(!viewedMask) onComposite(canvas.current)
        else {
          const surface = composite.current ??= window.document.createElement('canvas')
          if(surface.width !== doc.width || surface.height !== doc.height){surface.width=doc.width;surface.height=doc.height}
          const clean = surface.getContext('2d')!
          clean.clearRect(0,0,doc.width,doc.height)
          renderer.render(clean,doc,frame,images)
          onComposite(surface)
        }
      }
    }catch(error){onError(error instanceof Error?error.message:String(error))}
  },[document,frame,images,onion,maskView,target,selected,tick,onError,onComposite])
  /** Convert client pixels through the displayed canvas rectangle to source px. */
  const point=(event:React.PointerEvent):ImagePoint=>{const rect=canvas.current!.getBoundingClientRect();return {x:Math.max(-document.width,Math.min(document.width*2,(event.clientX-rect.left)*document.width/rect.width)),y:Math.max(-document.height,Math.min(document.height*2,(event.clientY-rect.top)*document.height/rect.height)),pressure:event.pointerType==='pen'?Math.max(.01,event.pressure):1}}
  const finish=(event:React.PointerEvent)=>{
    const g=gesture.current;if(!g||g.pointer!==event.pointerId)return
    gesture.current=null;onBusy(false)
    try{
      if(g.source!==store.getSnapshot()||g.frame!==frame)throw new Error('Image source changed during the gesture. Stroke cancelled.')
      if(g.tool==='select'&&g.delta){setSelection({x:Math.min(g.start.x,g.start.x+g.delta.x),y:Math.min(g.start.y,g.start.y+g.delta.y),width:Math.abs(g.delta.x),height:Math.abs(g.delta.y)});redraw();return}
      if(g.stroke)store.edit({kind:'operation',id:g.layer,frame:g.frame,mask:g.mask,operation:g.stroke})
      else {const change=moveEdit(g);if(change)store.edit(change)}
    }catch(error){onError(String(error))}
    redraw()
  }
  return <div className={styles.viewport} ref={viewport} onKeyDown={e=>{if(e.key==='Escape'&&gesture.current){e.preventDefault();e.stopPropagation();cancel()}}}>
    <div className={styles.canvasArea}><div className={styles.canvasWrap} style={{width:document.width*zoom,height:document.height*zoom}}>
      <canvas ref={canvas} className={styles.canvas} width={document.width} height={document.height} style={{width:document.width*zoom,height:document.height*zoom,cursor:tool==='pan'?'grab':tool==='move'?'move':'crosshair'}}
        tabIndex={0} aria-label="Image painting canvas"
        onPointerDown={e=>{
          if(disabled||e.button!==0&&e.button!==1||gesture.current)return
          e.preventDefault();e.currentTarget.focus();onError('')
          const active=e.button===1?'pan':tool,source=store.getSnapshot(),layer=source.document.layers.find(l=>l.id===selected)
          if(!['pan','select'].includes(active)&&(!layer||!layer.visible||layer.locked)){onError('Select a visible, unlocked layer.');return}
          try{
            const start=point(e),matrix=['pan','select'].includes(active)?Matrix2D.identity():imageLayerMatrix(document,selected,target==='mask').invert()
            const local=matrix.applyToPoint(start)
            const stroke:ImageStroke|undefined=active==='brush'||active==='erase'?{kind:'stroke',id:imageId(),mode:active==='erase'?'erase':'paint',...brush,...(selection?{clip:selectionPoints(selection).map(p=>matrix.applyToPoint(p))}:{}),points:[{...local,pressure:start.pressure}]}:undefined
            if(stroke&&target==='mask'&&!layer!.mask)throw new Error('Add a mask first.')
            gesture.current={pointer:e.pointerId,source,frame,layer:selected,mask:target==='mask',start,matrix,tool:active,stroke,scroll:{x:viewport.current!.scrollLeft,y:viewport.current!.scrollTop},client:{x:e.clientX,y:e.clientY}}
            e.currentTarget.setPointerCapture(e.pointerId);onBusy(true);redraw()
          }catch(error){onError(String(error));gesture.current=null}
        }}
        onPointerMove={e=>{
          const g=gesture.current;if(!g||g.pointer!==e.pointerId)return
          if(g.tool==='pan'){viewport.current!.scrollLeft=g.scroll!.x-(e.clientX-g.client.x);viewport.current!.scrollTop=g.scroll!.y-(e.clientY-g.client.y);return}
          const p=point(e)
          if(g.stroke){if(g.stroke.points.length>=4096){onError('Stroke reached 4096 samples. Release to commit, then continue.');return}
            const local=g.matrix.applyToPoint(p),last=g.stroke.points.at(-1)!
            if(Math.hypot(local.x-last.x,local.y-last.y)<.5)return
            g.stroke={...g.stroke,points:[...g.stroke.points,{...local,pressure:p.pressure}]}
          }else g.delta={x:p.x-g.start.x,y:p.y-g.start.y}
          redraw()
        }} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={()=>{if(gesture.current)cancel()}} />
      {uvGuide&&<svg className={`${styles.outline} ${styles.uvGuide}`} viewBox="0 0 1 1" preserveAspectRatio="none" role="img" aria-label="UV layout overlay">
        <path d={uvGuide} fill="none" stroke="#071426" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
        <path d={uvGuide} fill="none" stroke="#a0cefa" strokeWidth="1" vectorEffect="non-scaling-stroke"/>
      </svg>}
      {selection&&<svg className={styles.outline} width={document.width*zoom} height={document.height*zoom} aria-label="Paint selection"><rect x={selection.x*zoom} y={selection.y*zoom} width={selection.width*zoom} height={selection.height*zoom} fill="none" stroke="#1e55d6" strokeWidth="1.5" strokeDasharray="5 3"/></svg>}
    </div></div>
    <div className={styles.tools} style={{position:'sticky',bottom:0,width:'fit-content',margin:'0 10px 10px auto',border:'1px solid var(--ie-border)',borderRadius:6}}>
      <button disabled={disabled||!selected} onClick={()=>{
        try{const matrix=imageLayerMatrix(document,selected,target==='mask').invert();store.edit({kind:'operation',id:selected,frame,mask:target==='mask',operation:{kind:'fill',id:imageId(),mode:tool==='erase'?'erase':'paint',color:brush.color,opacity:brush.opacity,...(selection?{clip:selectionPoints(selection).map(p=>matrix.applyToPoint(p))}:{})}})}catch(error){onError(String(error))}
      }}>Fill {selection?'selection':'layer'}</button>
      {selection&&<button disabled={disabled} onClick={()=>setSelection(null)}>Deselect</button>}
      <button aria-label="Zoom out image" onClick={()=>onZoom(Math.max(.125,zoom/1.25))}>−</button><span>{Math.round(zoom*100)}%</span>
      <button aria-label="Zoom in image" onClick={()=>onZoom(Math.min(8,zoom*1.25))}>+</button>
      <button onClick={()=>onZoom(Math.max(.125,Math.min(4,(viewport.current!.clientWidth-96)/document.width,(viewport.current!.clientHeight-96)/document.height)))}>Fit</button>
    </div>
  </div>
}
/** Parent-space placement delta, preserving the captured source transform and
 * independent mask affine. Does not reuse an evaluated preview as source. */
function moveEdit(g:Gesture):ImageEdit|null {
  if(g.tool!=='move'||!g.delta||!g.delta.x&&!g.delta.y)return null
  const layer=g.source.document.layers.find(l=>l.id===g.layer)!,doc=g.source.document
  const parent=layer.parentId?imageLayerMatrix(doc,layer.parentId):Matrix2D.identity()
  if(g.mask){if(!layer.mask)throw new Error('Select a mask first.')
    const basis=layer.mask.linked?imageLayerMatrix(doc,layer.id):parent,delta=basis.invert().applyToVector(g.delta),m=layer.mask.matrix
    return {kind:'patchLayer',id:layer.id,patch:{mask:{...layer.mask,matrix:[m[0],m[1],m[2],m[3],m[4]+delta.x,m[5]+delta.y]}}}
  }
  const delta=parent.invert().applyToVector(g.delta)
  return {kind:'patchLayer',id:layer.id,patch:{transform:{...layer.transform,x:layer.transform.x+delta.x,y:layer.transform.y+delta.y}}}
}

/** Canvas-space rectangle corners in deterministic perimeter order. */
function selectionPoints(r:{x:number;y:number;width:number;height:number}){return [{x:r.x,y:r.y},{x:r.x+r.width,y:r.y},{x:r.x+r.width,y:r.y+r.height},{x:r.x,y:r.y+r.height}]}
