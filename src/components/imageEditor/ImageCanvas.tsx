import { useEffect,useRef,useState } from 'react'
import { ImageDocumentRenderer,ImageDocumentStore,editImageDocument,imageLayerMatrix,imageId,imageSelectionFromDrag,imageSelectionPoints,imagePixelMoveEdit,type ImageSelection,type ImageStroke,type ImagePoint,type ImageEdit,type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { renderSurfacePool } from '@/lib/render/resources/CanvasSurfacePool'
import styles from './imageEditor.module.css'
export interface ImageBrushSettings { size:number;opacity:number;flow:number;hardness:number;color:string }
export type ImageTool='brush'|'erase'|'move'|'pan'|'select'|'pixels'
interface Gesture { pointer:number; source:ImageDocumentSnapshot; frame:string; layer:string; mask:boolean; start:ImagePoint; matrix:Matrix2D; tool:ImageTool; stroke?:ImageStroke; delta?:{x:number;y:number}; selection?:ImageSelection;copy?:boolean;scroll?:{x:number;y:number};client:{x:number;y:number} }
/** One pointer capture owns a transient recipe/move preview. Commit is one
 * source command on pointer-up; Escape/cancel/source changes discard it. Draw
 * is RAF-coalesced, independent of event frequency and ordinary scene history.
 * Native painting stays fixed-resolution; pan/zoom changes only CSS inspection. */
export function ImageCanvas({store,frame,selected,target,tool,brush,images,zoom,onZoom,onion,maskView,onBusy,onError,disabled=false}:{store:ImageDocumentStore;frame:string;selected:string;target:'paint'|'mask';tool:ImageTool;brush:ImageBrushSettings;images:ReadonlyMap<string,CanvasImageSource>;zoom:number;onZoom:(n:number)=>void;onion:boolean;maskView:boolean;onBusy:(b:boolean)=>void;onError:(s:string)=>void;disabled?:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null),viewport=useRef<HTMLDivElement>(null),gesture=useRef<Gesture|null>(null),raf=useRef<number|null>(null)
  const [selection,setSelection]=useState<ImageSelection|null>(null)
  const [tick,setTick]=useState(0),document=store.getSnapshot().document
  useEffect(()=>{
    const view=viewport.current
    if(view)onZoom(Math.max(.125,Math.min(4,(view.clientWidth-96)/document.width,(view.clientHeight-96)/document.height)))
    setSelection(null)
  },[document.id])
  const redraw=()=>{if(raf.current===null)raf.current=requestAnimationFrame(()=>{raf.current=null;setTick(n=>n+1)})}
  const cancel=()=>{gesture.current=null;onBusy(false);redraw()}
  /** Explicit pixel edit controls share the same recipe/Undo path as dragging. */
  const movePixels=(delta:{x:number;y:number},copy=false)=>{
    if(disabled||gesture.current||!selection)return
    try{if(target==='mask')throw new Error('Choose Paint image to move pixels. Masks retain their separate Move layer control.')
      const edit=imagePixelMoveEdit(store.getSnapshot().document,selected,frame,selection,delta,copy)
      if(edit){store.edit(edit);setSelection({...selection,x:selection.x+Math.round(delta.x),y:selection.y+Math.round(delta.y)})}
    }catch(error){onError(String(error))}
  }
  const deletePixels=()=>{
    if(disabled||gesture.current||!selection)return
    try{const inverse=imageLayerMatrix(document,selected,target==='mask').invert();store.edit({kind:'operation',id:selected,frame,mask:target==='mask',operation:{kind:'fill',id:imageId(),mode:'erase',color:'#ffffff',opacity:1,clip:imageSelectionPoints(selection).map(p=>inverse.applyToPoint(p))}})}catch(error){onError(String(error))}
  }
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
      renderer.render(ctx,doc,frame,images,maskView&&target==='mask'?selected:undefined)
    }catch(error){onError(error instanceof Error?error.message:String(error))}
  },[document,frame,images,onion,maskView,target,selected,tick,onError])
  /** Convert client pixels through the displayed canvas rectangle to source px. */
  const point=(event:React.PointerEvent):ImagePoint=>{const rect=canvas.current!.getBoundingClientRect();return {x:Math.max(-document.width,Math.min(document.width*2,(event.clientX-rect.left)*document.width/rect.width)),y:Math.max(-document.height,Math.min(document.height*2,(event.clientY-rect.top)*document.height/rect.height)),pressure:event.pointerType==='pen'?Math.max(.01,event.pressure):1}}
  const finish=(event:React.PointerEvent)=>{
    const g=gesture.current;if(!g||g.pointer!==event.pointerId)return
    gesture.current=null;onBusy(false)
    try{
      if(g.source!==store.getSnapshot()||g.frame!==frame)throw new Error('Image source changed during the gesture. Stroke cancelled.')
      if(g.tool==='select'){setSelection(imageSelectionFromDrag(g.start,{x:g.start.x+(g.delta?.x??0),y:g.start.y+(g.delta?.y??0)},document.width,document.height));redraw();return}
      if(g.stroke)store.edit({kind:'operation',id:g.layer,frame:g.frame,mask:g.mask,operation:g.stroke})
      else {const change=moveEdit(g);if(change){store.edit(change);if(g.tool==='pixels'&&g.selection&&g.delta)setSelection({...g.selection,x:g.selection.x+Math.round(g.delta.x),y:g.selection.y+Math.round(g.delta.y)})}}
    }catch(error){onError(String(error))}
    redraw()
  }
  const active=gesture.current,blocked=disabled||!!active
  const outline=active?.tool==='select'?imageSelectionFromDrag(active.start,{x:active.start.x+(active.delta?.x??0),y:active.start.y+(active.delta?.y??0)},document.width,document.height)
    :active?.tool==='pixels'&&active.selection?{...active.selection,x:active.selection.x+Math.round(active.delta?.x??0),y:active.selection.y+Math.round(active.delta?.y??0)}:selection
  return <div className={styles.viewport} ref={viewport} onKeyDown={e=>{
    if((e.target as HTMLElement).closest('input,select,textarea'))return
    if(e.key==='Escape'&&(gesture.current||selection)){e.preventDefault();e.stopPropagation();if(gesture.current)cancel();else setSelection(null)}
    else if(!disabled&&!gesture.current&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();e.stopPropagation();setSelection({x:0,y:0,width:document.width,height:document.height})}
    else if(!disabled&&!gesture.current&&selection&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();e.stopPropagation();deletePixels()}
    else if(!disabled&&!gesture.current&&selection&&tool==='pixels'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();e.stopPropagation();const step=e.shiftKey?10:1;movePixels({x:e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,y:e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0},e.altKey)
    }
  }}>
    <div className={styles.canvasArea}><div className={styles.canvasWrap} style={{width:document.width*zoom,height:document.height*zoom}}>
      <canvas ref={canvas} className={styles.canvas} width={document.width} height={document.height} style={{width:document.width*zoom,height:document.height*zoom,cursor:tool==='pan'?'grab':tool==='move'||tool==='pixels'?'move':'crosshair'}}
        tabIndex={0} aria-label="Image painting canvas"
        onPointerDown={e=>{
          if(disabled||e.button!==0&&e.button!==1||gesture.current)return
          e.preventDefault();e.currentTarget.focus();onError('')
          const active=e.button===1?'pan':tool,source=store.getSnapshot(),layer=source.document.layers.find(l=>l.id===selected)
          if(!['pan','select'].includes(active)&&(!layer||!layer.visible||layer.locked)){onError('Select a visible, unlocked layer.');return}
          try{
            if(active==='pixels'&&(target==='mask'||layer?.kind!=='raster'||!selection))throw new Error('Select image pixels on a raster layer first. Pixel moves do not move masks or group composites.')
            const start=point(e),matrix=['pan','select'].includes(active)?Matrix2D.identity():imageLayerMatrix(document,selected,target==='mask').invert()
            if(active==='pixels'&&selection&&(start.x<selection.x||start.x>selection.x+selection.width||start.y<selection.y||start.y>selection.y+selection.height))throw new Error('Drag inside the selected pixels.')
            const local=matrix.applyToPoint(start)
            const stroke:ImageStroke|undefined=active==='brush'||active==='erase'?{kind:'stroke',id:imageId(),mode:active==='erase'?'erase':'paint',...brush,...(selection?{clip:imageSelectionPoints(selection).map(p=>matrix.applyToPoint(p))}:{}),points:[{...local,pressure:start.pressure}]}:undefined
            if(stroke&&target==='mask'&&!layer!.mask)throw new Error('Add a mask first.')
            gesture.current={pointer:e.pointerId,source,frame,layer:selected,mask:target==='mask',start,matrix,tool:active,stroke,selection:selection??undefined,copy:e.altKey,scroll:{x:viewport.current!.scrollLeft,y:viewport.current!.scrollTop},client:{x:e.clientX,y:e.clientY}}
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
      {outline&&<svg className={styles.outline} width={document.width*zoom} height={document.height*zoom} aria-label="Paint selection"><rect x={outline.x*zoom} y={outline.y*zoom} width={outline.width*zoom} height={outline.height*zoom} fill="none" stroke="#84c1ff" strokeWidth="1.5" strokeDasharray="5 3"/></svg>}
    </div></div>
    <div className={styles.tools} style={{position:'sticky',bottom:0,width:'fit-content',margin:'0 10px 10px auto',border:'1px solid var(--ie-border)',borderRadius:6}}>
      <button disabled={blocked||!selected} onClick={()=>{
        try{const matrix=imageLayerMatrix(document,selected,target==='mask').invert();store.edit({kind:'operation',id:selected,frame,mask:target==='mask',operation:{kind:'fill',id:imageId(),mode:tool==='erase'?'erase':'paint',color:brush.color,opacity:brush.opacity,...(selection?{clip:imageSelectionPoints(selection).map(p=>matrix.applyToPoint(p))}:{})}})}catch(error){onError(String(error))}
      }}>Fill {selection?'selection':'layer'}</button>
      {selection&&<button disabled={blocked} onClick={()=>setSelection(null)}>Deselect</button>}
      <button disabled={blocked} onClick={()=>setSelection({x:0,y:0,width:document.width,height:document.height})}>Select all</button>
      {selection&&<><button disabled={blocked||target==='mask'} onClick={()=>movePixels({x:16,y:16},true)}>Duplicate pixels</button><button disabled={blocked} onClick={deletePixels}>{target==='mask'?'Hide selection':'Delete pixels'}</button></>}
      <button aria-label="Zoom out image" disabled={!!active} onClick={()=>onZoom(Math.max(.125,zoom/1.25))}>−</button><span>{Math.round(zoom*100)}%</span>
      <button aria-label="Zoom in image" disabled={!!active} onClick={()=>onZoom(Math.min(8,zoom*1.25))}>+</button>
      <button disabled={!!active} onClick={()=>onZoom(Math.max(.125,Math.min(4,(viewport.current!.clientWidth-96)/document.width,(viewport.current!.clientHeight-96)/document.height)))}>Fit</button>
    </div>
  </div>
}
/** Parent-space placement delta, preserving the captured source transform and
 * independent mask affine. Does not reuse an evaluated preview as source. */
function moveEdit(g:Gesture):ImageEdit|null {
  if(g.tool==='pixels'&&g.selection&&g.delta)return imagePixelMoveEdit(g.source.document,g.layer,g.frame,g.selection,g.delta,g.copy)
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
