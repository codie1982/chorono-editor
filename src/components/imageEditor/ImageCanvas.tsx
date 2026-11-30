import { useCallback,useEffect,useImperativeHandle,useMemo,useRef,useState,useSyncExternalStore,type Ref } from 'react'
import { ImageDocumentRenderer,ImageDocumentStore,editImageDocument,imageLayerMatrix,imageId,imageSelectionFromDrag,imagePixelMoveEdit,type ImageSelection,type ImageStroke,type ImagePoint,type ImageEdit,type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import type { Guide } from '@/lib/snap/AlignmentGuides'
import type { SnapSettings } from '@/app/hooks/useSnapSettings'
import { createImageSelectionSnap,snapImageSelectionRect } from '@/lib/asset/imageDocument/selectionSnap'
import { imageLassoSelection,imagePixelTransformEdit,imageSelectionClip,imageSelectionContains,imageSelectionFromRings,translateImageSelection } from '@/lib/asset/imageDocument/selection'
import { sampleRasterRegion } from '@/lib/asset/imageDocument/sampleRasterRegion'
import { captureImageSelection,imageClipboard } from '@/lib/asset/imageDocument/clipboard'
import { LassoPath } from '@/lib/selection/LassoPath'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { renderSurfacePool } from '@/lib/render/resources/CanvasSurfacePool'
import { canvasPointerWorld } from '../canvas/interactions/canvasCoordinates'
import { ImageViewportGrid } from './ImageViewportGrid'
import { ImageCanvasRulers } from './ImageCanvasRulers'
import styles from './imageEditor.module.css'
export interface ImageBrushSettings { size:number;opacity:number;flow:number;hardness:number;color:string }
export type ImageTool='brush'|'erase'|'move'|'pan'|'select'|'lasso'|'wand'|'flood'|'pixels'
export type ImageClipboardShortcut=(event:React.KeyboardEvent)=>boolean
interface PixelTransformDraft {
  source:ImageDocumentSnapshot
  frame:string
  layer:string
  rotation:string
  scaleX:string
  scaleY:string
}
interface Gesture { pointer:number; source:ImageDocumentSnapshot; frame:string; layer:string; mask:boolean; start:ImagePoint; end?:ImagePoint; snaps?:readonly Guide[]; matrix:Matrix2D; tool:ImageTool; stroke?:ImageStroke; lasso?:LassoPath; delta?:{x:number;y:number}; selection?:ImageSelection;copy?:boolean;scroll?:{x:number;y:number};client:{x:number;y:number} }
/** One pointer capture owns a transient recipe/move preview. Commit is one
 * source command on pointer-up; Escape/cancel/source changes discard it. Draw
 * is RAF-coalesced, independent of event frequency and ordinary scene history.
 * Native painting stays fixed-resolution; pan/zoom changes only CSS inspection. */
export function ImageCanvas({store,frame,selected,target,tool,brush,tolerance,snap,images,zoom,onZoom,onion,maskView,onBusy,onError,clipboardShortcut,uvGuide,onComposite,disabled=false}:{store:ImageDocumentStore;frame:string;selected:string;target:'paint'|'mask';tool:ImageTool;brush:ImageBrushSettings;tolerance:number;snap:SnapSettings;images:ReadonlyMap<string,CanvasImageSource>;zoom:number;onZoom:(n:number)=>void;onion:boolean;maskView:boolean;onBusy:(b:boolean)=>void;onError:(s:string)=>void;clipboardShortcut:Ref<ImageClipboardShortcut>;uvGuide?:string;onComposite?:(canvas:HTMLCanvasElement)=>void;disabled?:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null),composite=useRef<HTMLCanvasElement|null>(null),gesture=useRef<Gesture|null>(null),raf=useRef<number|null>(null)
  const [viewport,setViewport]=useState<HTMLDivElement|null>(null)
  const [selection,setSelection]=useState<ImageSelection|null>(null)
  const clipboardJob=useRef<AbortController|null>(null)
  const [guideDragging,setGuideDragging]=useState(false)
  const onGuideBusy=useCallback((value:boolean)=>{setGuideDragging(value);onBusy(value)},[onBusy])
  const [capturing,setCapturing]=useState(false)
  const [transform,setTransform]=useState<PixelTransformDraft|null>(null)
  const snapEngine=useMemo(()=>createImageSelectionSnap(snap),[snap])
  const canPaste=useSyncExternalStore(imageClipboard.subscribe,imageClipboard.getSnapshot,()=>false)
  const [tick,setTick]=useState(0),document=store.getSnapshot().document
  /** Fit the canvas into the scrollport, leaving the existing editing margin. */
  const fit=()=>{
    if(!viewport)return
    viewport.scrollTo(0,0)
    onZoom(Math.max(.125,Math.min(4,(viewport.clientWidth-96)/document.width,(viewport.clientHeight-96)/document.height)))
  }
  useEffect(()=>{
    fit()
    setSelection(null)
  },[document.id,viewport])
  const raster=document.layers.find(layer=>layer.id===selected)
  const clipboardTarget=target==='paint'&&raster?.kind==='raster'&&raster.visible&&!raster.locked
  useEffect(()=>()=>{clipboardJob.current?.abort()},[store,document.id,frame,selected,target])
  useEffect(()=>()=>{clipboardJob.current=null},[])
  const transforming=!!transform&&transform.source===store.getSnapshot()&&transform.frame===frame
    &&transform.layer===selected&&clipboardTarget
  const transformPreview=useMemo(()=>{
    if(!transform||!transforming||!selection)return null
    try{
      if(!transform.rotation.trim()||!transform.scaleX.trim()||!transform.scaleY.trim()){
        return {error:'Enter an angle and both scales.'}
      }
      const change=imagePixelTransformEdit(document,selected,frame,selection,Number(transform.rotation),
        Number(transform.scaleX)/100,Number(transform.scaleY)/100)
      return change?{change,document:editImageDocument(document,change.edit)}:null
    }catch(error){return {error:error instanceof Error?error.message:String(error)}}
  },[document,frame,selected,selection,transform,transforming])
  useEffect(()=>{
    if(transform&&!transforming){setTransform(null);onBusy(false)}
  },[transform,transforming,onBusy])
  /** Clear the ephemeral transform. Apply publishes the same recipe shown by
   * preview, as a single undoable edit against the captured raster cel. */
  const finishTransform=(apply:boolean)=>{
    if(apply){
      if(!transforming||!transformPreview?.document)return
      try{store.commit(transformPreview.document);setSelection(transformPreview.change.bounds)}
      catch(error){onError(String(error));return}
    }
    setTransform(null);onBusy(false);canvas.current?.focus({preventScroll:true})
  }
  const redraw=()=>{if(raf.current===null)raf.current=requestAnimationFrame(()=>{raf.current=null;setTick(n=>n+1)})}
  const cancel=()=>{gesture.current=null;onBusy(false);redraw()}
  /** Explicit pixel edit controls share the same recipe/Undo path as dragging. */
  const movePixels=(delta:{x:number;y:number},copy=false)=>{
    if(disabled||guideDragging||gesture.current||clipboardJob.current||!selection)return
    try{if(target==='mask')throw new Error('Choose Paint image to move pixels. Masks retain their separate Move layer control.')
      const edit=imagePixelMoveEdit(store.getSnapshot().document,selected,frame,selection,delta,copy)
      if(edit){store.edit(edit);setSelection(translateImageSelection(selection,delta))}
    }catch(error){onError(String(error))}
  }
  const deletePixels=()=>{
    if(disabled||guideDragging||gesture.current||clipboardJob.current||!selection)return
    try{eraseSelection(selection)}catch(error){onError(String(error))}
  }
  /** Clear a document-space rectangle in the active cel as one source edit. */
  const eraseSelection=(rect:ImageSelection)=>{
    const mask=target==='mask',inverse=imageLayerMatrix(document,selected,mask).invert()
    store.edit({kind:'operation',id:selected,frame,mask,operation:{kind:'fill',id:imageId(),mode:'erase',
      color:'#ffffff',opacity:1,clip:imageSelectionClip(rect,inverse)}})
  }
  /** Publish captured pixels only after a successful Cut. A stale or failed
   * capture leaves both the previous clipboard and original pixels intact. */
  const copyPixels=async(cut:boolean)=>{
    if(disabled||guideDragging||transforming||gesture.current||clipboardJob.current||!clipboardTarget||!selection)return
    const controller=new AbortController(),source=store.getSnapshot()
    clipboardJob.current=controller
    setCapturing(true);onBusy(true);onError('')
    try{
      const entry=await captureImageSelection(source.document,selected,frame,selection,images,controller.signal)
      let transferred=false
      try{
        if(controller.signal.aborted||store.getSnapshot()!==source)return
        if(cut)eraseSelection({...entry.value.rect,path:selection.path})
        imageClipboard.replace(entry)
        transferred=true
      }finally{if(!transferred)entry.release()}
    }catch(error){if(!controller.signal.aborted)onError(String(error))}
    finally{
      if(clipboardJob.current===controller){
        clipboardJob.current=null;setCapturing(false);onBusy(false)
      }
    }
  }
  /** Paste at the stored document origin, then select the placed rectangle. */
  const pastePixels=()=>{
    if(disabled||guideDragging||transforming||gesture.current||clipboardJob.current||!clipboardTarget||!canPaste)return
    try{
      onError('')
      const placed=imageClipboard.paste(store,selected,frame)
      if(placed)setSelection(placed)
    }catch(error){onError(String(error))}
  }
  useImperativeHandle(clipboardShortcut,()=>event=>{
    if(!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey)return false
    const key=event.key.toLowerCase()
    if(key==='v'&&clipboardTarget&&canPaste){pastePixels();return true}
    if((key==='x'||key==='c')&&clipboardTarget&&selection){void copyPixels(key==='x');return true}
    return false
  })
  useEffect(()=>()=>{if(raf.current!==null)cancelAnimationFrame(raf.current)},[])
  useEffect(()=>{if(gesture.current&&(gesture.current.source!==store.getSnapshot()||gesture.current.frame!==frame))cancel()},[document,frame])
  const preview=():typeof document=>{
    if(transformPreview?.document)return transformPreview.document
    const g=gesture.current;if(!g||g.tool==='pan'||g.tool==='select'||g.tool==='lasso')return document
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
      if (onComposite) {
        if (!viewedMask && !onion) onComposite(canvas.current)
        else {
          const surface = composite.current ??= window.document.createElement('canvas')
          if (surface.width !== doc.width || surface.height !== doc.height) { surface.width = doc.width; surface.height = doc.height }
          const clean = surface.getContext('2d')!
          clean.clearRect(0, 0, doc.width, doc.height)
          renderer.render(clean, doc, frame, images)
          onComposite(surface)
        }
      }
    }catch(error){onError(error instanceof Error?error.message:String(error))}
  },[document,frame,images,onion,maskView,target,selected,tick,onError,onComposite,transformPreview])
  /** Share the 2D canvas conversion, then bound captured texture samples. */
  const point=(event:React.PointerEvent):ImagePoint=>{
    const {x,y}=canvasPointerWorld(canvas.current!,event.clientX,event.clientY)
    return {x:Math.max(-document.width,Math.min(document.width*2,x)),
      y:Math.max(-document.height,Math.min(document.height*2,y)),pressure:event.pointerType==='pen'?Math.max(.01,event.pressure):1}
  }
  /** Apply the same snapped point/edge to pointer preview and final release. */
  const sampleSelection=(g:Gesture,p:ImagePoint,client:{x:number;y:number},final=false)=>{
    const moving=g.tool==='pixels'?g.selection:undefined
    if(moving&&client.x===g.client.x&&client.y===g.client.y){
      g.delta={x:0,y:0};g.snaps=[];return
    }
    const raw=moving?{x:moving.x+p.x-g.start.x,y:moving.y+p.y-g.start.y,width:moving.width,height:moving.height}
      :{x:p.x,y:p.y,width:0,height:0}
    const snapped=snapImageSelectionRect(snapEngine,g.source.document,raw,zoom)
    const position=snapped.point
    g.snaps=snapped.guides
    if(moving)g.delta={x:position.x-moving.x,y:position.y-moving.y}
    else{
      g.end={...p,x:position.x,y:position.y}
      g.lasso?.append(g.end,client,final)
    }
  }
  const finish=(event:React.PointerEvent)=>{
    const g=gesture.current;if(!g||g.pointer!==event.pointerId)return
    gesture.current=null;onBusy(false)
    try{
      if(g.source!==store.getSnapshot()||g.frame!==frame)throw new Error('Image source changed during the gesture. Stroke cancelled.')
      if(g.tool==='select'||g.tool==='lasso'||g.tool==='pixels'){
        sampleSelection(g,point(event),{x:event.clientX,y:event.clientY},true)
      }
      if(g.tool==='select'){
        setSelection(imageSelectionFromDrag(g.start,g.end??g.start,document.width,document.height))
        redraw();return
      }
      if(g.lasso){
        setSelection(imageLassoSelection(g.lasso.points(),document.width,document.height))
        redraw();return
      }
      if(g.stroke)store.edit({kind:'operation',id:g.layer,frame:g.frame,mask:g.mask,operation:g.stroke})
      else {const change=moveEdit(g);if(change){store.edit(change);if(g.tool==='pixels'&&g.selection&&g.delta)setSelection(translateImageSelection(g.selection,g.delta))}}
    }catch(error){onError(String(error))}
    redraw()
  }
  /** Both click tools sample the active cel once. The wand stores a transient
   * document-space selection. Flood Fill records one cel-local clipped fill. */
  const sampleRegion=(mode:'wand'|'flood',seed:ImagePoint)=>{
    if(target!=='paint'||raster?.kind!=='raster'||!raster.visible||mode==='flood'&&raster.locked){
      throw new Error('Choose a visible raster layer. Unlock it to use Flood Fill.')
    }
    const region=sampleRasterRegion(document,selected,frame,seed,tolerance,images,mode==='flood'?selection:null)
    if(mode==='wand'){
      const matrix=imageLayerMatrix(document,selected)
      const rings=region?.rings.map(ring=>ring.map(point=>matrix.applyToPoint(point)))
      setSelection(rings?imageSelectionFromRings(rings,document.width,document.height):null)
    }else if(region){
      store.edit({kind:'operation',id:selected,frame,mask:false,
        operation:{kind:'fill',id:imageId(),mode:'paint',color:brush.color,opacity:brush.opacity,clip:region}})
    }
  }
  const active=gesture.current,guideToolsDisabled=disabled||capturing||transforming||!!active
  const blocked=guideToolsDisabled||guideDragging
  const freehand=active?.lasso?.points()
  const outline=active?.tool==='select'?imageSelectionFromDrag(active.start,active.end??active.start,document.width,document.height)
    :active?.tool==='pixels'&&active.selection?translateImageSelection(active.selection,active.delta??{x:0,y:0}):selection
  const rings=transformPreview?.change?.outline??outline?.path?.rings
  return <div className={styles.viewportFrame}><div className={styles.viewport} ref={setViewport} onKeyDown={e=>{
    if(transforming){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finishTransform(false)}
      return
    }
    if(e.defaultPrevented||guideDragging||capturing||(e.target as HTMLElement).closest('input,select,textarea'))return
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
          if(disabled||guideDragging||transforming||e.button!==0&&e.button!==1||gesture.current||clipboardJob.current)return
          e.preventDefault();e.currentTarget.focus({preventScroll:true});onError('')
          const active=e.button===1?'pan':tool,source=store.getSnapshot(),layer=source.document.layers.find(l=>l.id===selected)
          try{
            if(active==='wand'||active==='flood'){sampleRegion(active,point(e));return}
            if(!['pan','select','lasso'].includes(active)&&(!layer||!layer.visible||layer.locked))throw new Error('Select a visible, unlocked layer.')
            if(active==='pixels'&&(target==='mask'||layer?.kind!=='raster'||!selection))throw new Error('Select image pixels on a raster layer first. Pixel moves do not move masks or group composites.')
            const rawStart=point(e)
            const acquired=(active==='select'||active==='lasso')
              ?snapImageSelectionRect(snapEngine,document,{...rawStart,width:0,height:0},zoom):undefined
            const start=acquired?{...rawStart,...acquired.point}:rawStart
            const matrix=['pan','select','lasso'].includes(active)?Matrix2D.identity():imageLayerMatrix(document,selected,target==='mask').invert()
            if(active==='pixels'&&selection&&!imageSelectionContains(selection,start))throw new Error('Drag inside the selected pixels.')
            const local=matrix.applyToPoint(start)
            const stroke:ImageStroke|undefined=active==='brush'||active==='erase'?{kind:'stroke',id:imageId(),mode:active==='erase'?'erase':'paint',...brush,...(selection?{clip:imageSelectionClip(selection,matrix)}:{}),points:[{...local,pressure:start.pressure}]}:undefined
            if(stroke&&target==='mask'&&!layer!.mask)throw new Error('Add a mask first.')
            gesture.current={pointer:e.pointerId,source,frame,layer:selected,mask:target==='mask',start,snaps:acquired?.guides,matrix,tool:active,stroke,lasso:active==='lasso'?new LassoPath(start,{x:e.clientX,y:e.clientY}):undefined,selection:selection??undefined,copy:e.altKey,scroll:{x:viewport!.scrollLeft,y:viewport!.scrollTop},client:{x:e.clientX,y:e.clientY}}
            e.currentTarget.setPointerCapture(e.pointerId);onBusy(true);redraw()
          }catch(error){onError(String(error));gesture.current=null}
        }}
        onPointerMove={e=>{
          const g=gesture.current;if(!g||g.pointer!==e.pointerId)return
          if(g.tool==='pan'){viewport!.scrollLeft=g.scroll!.x-(e.clientX-g.client.x);viewport!.scrollTop=g.scroll!.y-(e.clientY-g.client.y);return}
          const p=point(e)
          if(g.stroke){if(g.stroke.points.length>=4096){onError('Stroke reached 4096 samples. Release to commit, then continue.');return}
            const local=g.matrix.applyToPoint(p),last=g.stroke.points.at(-1)!
            if(Math.hypot(local.x-last.x,local.y-last.y)<.5)return
            g.stroke={...g.stroke,points:[...g.stroke.points,{...local,pressure:p.pressure}]}
          }else if(g.tool==='select'||g.lasso||g.tool==='pixels')sampleSelection(g,p,{x:e.clientX,y:e.clientY})
          else g.delta={x:p.x-g.start.x,y:p.y-g.start.y}
          redraw()
        }} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={()=>{if(gesture.current)cancel()}} />
      {uvGuide && <svg className={`${styles.outline} ${styles.uvGuide}`} viewBox="0 0 1 1" preserveAspectRatio="none" role="img" aria-label="UV layout overlay">
        <path d={uvGuide} fill="none" stroke="#071426" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        <path d={uvGuide} fill="none" stroke="#a0cefa" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>}
      {snap.grid.visible&&<ImageViewportGrid width={document.width} height={document.height}
        step={snap.grid.sizePx} inFront={!!snap.grid.inFront}/>}
      {(outline||freehand)&&<svg className={styles.outline} width={document.width*zoom} height={document.height*zoom}
        viewBox={`0 0 ${document.width} ${document.height}`} aria-label="Paint selection">
        <g fill="none" stroke="#84c1ff" strokeWidth="1.5" strokeDasharray="5 3">
          {freehand?<polyline points={freehand.map(point=>`${point.x},${point.y}`).join(' ')} vectorEffect="non-scaling-stroke"/>
            :rings?<path d={rings.map(ring=>`M${ring.map(point=>`${point.x},${point.y}`).join(' L')} Z`).join(' ')} vectorEffect="non-scaling-stroke"/>
            :outline&&<rect x={outline.x} y={outline.y} width={outline.width} height={outline.height} vectorEffect="non-scaling-stroke"/>}
        </g>
      </svg>}
    </div></div>
    {transforming&&transform&&<div className={`${styles.tools} ${styles.canvasTools}`} role="group" aria-label="Transform selected pixels">
      <label>Rotation °<input type="number" aria-label="Pixel rotation" min={-360} max={360} step={1}
        autoFocus value={transform.rotation} onChange={event=>setTransform({...transform,rotation:event.target.value})}/></label>
      {(['scaleX','scaleY'] as const).map((axis,index)=><label key={axis}>Scale {index===0?'X':'Y'} %
        <input type="number" aria-label={index===0?'Pixel scale X':'Pixel scale Y'} min={1} max={800} step="any"
          value={transform[axis]} onChange={event=>setTransform({...transform,[axis]:event.target.value})}/>
      </label>)}
      <button className={styles.primary} disabled={!transformPreview?.document} onClick={()=>finishTransform(true)}>Apply transform</button>
      <button onClick={()=>finishTransform(false)}>Cancel transform</button>
      {transformPreview?.error&&<span role="status">{transformPreview.error}</span>}
    </div>}
    {!transforming&&<div className={`${styles.tools} ${styles.canvasTools}`}>
      <button disabled={blocked||!selected} onClick={()=>{
        try{const matrix=imageLayerMatrix(document,selected,target==='mask').invert();store.edit({kind:'operation',id:selected,frame,mask:target==='mask',operation:{kind:'fill',id:imageId(),mode:tool==='erase'?'erase':'paint',color:brush.color,opacity:brush.opacity,...(selection?{clip:imageSelectionClip(selection,matrix)}:{})}})}catch(error){onError(String(error))}
      }}>Fill {selection?'selection':'layer'}</button>
      {selection&&<button disabled={blocked} onClick={()=>setSelection(null)}>Deselect</button>}
      <button disabled={blocked} onClick={()=>setSelection({x:0,y:0,width:document.width,height:document.height})}>Select all</button>
      <button disabled={blocked||!clipboardTarget||!selection} onClick={()=>void copyPixels(true)}>Cut pixels</button>
      <button disabled={blocked||!clipboardTarget||!selection} onClick={()=>void copyPixels(false)}>Copy pixels</button>
      <button disabled={blocked||!clipboardTarget||!canPaste} onClick={pastePixels}>Paste pixels</button>
      {selection&&<button disabled={blocked||!clipboardTarget} onClick={()=>{
        setTransform({source:store.getSnapshot(),frame,layer:selected,rotation:'0',scaleX:'100',scaleY:'100'})
        onError('');onBusy(true)
      }}>Transform pixels</button>}
      {selection&&<><button disabled={blocked||target==='mask'} onClick={()=>movePixels({x:16,y:16},true)}>Duplicate pixels</button><button disabled={blocked} onClick={deletePixels}>{target==='mask'?'Hide selection':'Delete pixels'}</button></>}
      <button aria-label="Zoom out image" disabled={!!active} onClick={()=>onZoom(Math.max(.125,zoom/1.25))}>−</button><span>{Math.round(zoom*100)}%</span>
      <button aria-label="Zoom in image" disabled={!!active} onClick={()=>onZoom(Math.min(8,zoom*1.25))}>+</button>
      <button disabled={!!active} onClick={fit}>Fit</button>
    </div>}
  </div>
    {viewport&&canvas.current&&<ImageCanvasRulers viewport={viewport} canvas={canvas.current} document={document}
      store={store} zoom={zoom} snaps={active?.snaps} disabled={guideToolsDisabled} onBusy={onGuideBusy}/>}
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
