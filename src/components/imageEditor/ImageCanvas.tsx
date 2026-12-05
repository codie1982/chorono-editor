import { useCallback,useEffect,useImperativeHandle,useMemo,useRef,useState,useSyncExternalStore,type Ref } from 'react'
import { ImageDocumentRenderer,ImageDocumentStore,editImageDocument,imageLayerMatrix,imageId,imageSelectionFromDrag,imagePixelMoveEdit,type ImageClip,type ImageMask,type ImageSelection,type ImageStroke,type ImagePoint,type ImageEdit,type ImageDocumentSnapshot,type LayeredImageDocument } from '@/lib/asset/imageDocument'
import type { Guide } from '@/lib/snap/AlignmentGuides'
import type { SnapSettings } from '@/app/hooks/useSnapSettings'
import { createImageSelectionSnap,snapImageSelectionRect } from '@/lib/asset/imageDocument/selectionSnap'
import { imageLassoSelection,imagePixelTransformEdit,imageSelectionClip,imageSelectionContains,imageSelectionCoverage,imageSelectionFromCoverage,imageSelectionFromRings,translateImageSelection } from '@/lib/asset/imageDocument/selection'
import { sampleRasterCoverage,sampleRasterRegion } from '@/lib/asset/imageDocument/sampleRasterRegion'
import { imageCoverageRings } from '@/lib/asset/imageDocument/connectedPixels'
import { alphaImageCoverage,combineImageCoverage,imageCoverage,invertImageCoverage,rasterImageCoverage,transformImageCoverage,type ImageCoverage,type ImageCoverageMode } from '@/lib/asset/imageDocument/f1/coverage'
import { featherFloatSelection } from '@/lib/asset/imageDocument/f1/FloatImagePresentation'
import { imageCoverageReference,prepareImageCoverage,saveImageCoverage,type PreparedImageCoverage } from '@/lib/asset/imageDocument/f1/coverageAsset'
import { paintImageCoverage } from '@/lib/asset/imageDocument/f1/coveragePainting'
import { captureImageSelection,imageClipboard } from '@/lib/asset/imageDocument/clipboard'
import { LassoPath } from '@/lib/selection/LassoPath'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { renderSurfacePool } from '@/lib/render/resources/CanvasSurfacePool'
import { editorResourceBudget } from '@/lib/resources/budget'
import { canvasPointerWorld } from '../canvas/interactions/canvasCoordinates'
import { ImageViewportGrid } from './ImageViewportGrid'
import { ImageCanvasRulers } from './ImageCanvasRulers'
import { ImageRepeatPreview } from './ImageRepeatPreview'
import { ImageWorkspaceMenu, type ImageMenuItem } from './ImageWorkspaceMenu'
import ContextMenu from '../ui/ContextMenu'
import { ImageTransformHandles } from './ImageTransformHandles'
import styles from './imageEditor.module.css'
export interface ImageBrushSettings { size:number;opacity:number;flow:number;hardness:number;color:string }
export type ImageTool='brush'|'erase'|'move'|'pan'|'select'|'ellipse'|'lasso'|'polygon'|'wand'|'flood'|'pixels'|'transform'|'inspect'|'zoom'
export type ImageClipboardShortcut=(event:React.KeyboardEvent)=>boolean
/** One armed inspector request in document pixel coordinates. */
export interface ImageViewportSample {
  pick(x: number, y: number): void
  cancel(): void
}
/** Commands exposed to contextual workspace controls for the current canvas.
 * Selections are view-local, while selection-to-mask is one abortable edit. */
export interface ImageSelectionControls {
  hasSelection:boolean
  canLoadMask:boolean
  mode:ImageCoverageMode
  setMode(mode:ImageCoverageMode):void
  selectAll():void
  deselect():void
  invert():void
  feather(sigma:number):void
  fromSelection(mode?:Exclude<ImageCoverageMode,'subtract'>):void
  loadMask():void
  quickMask:boolean
  toggleQuickMask():void
}
interface PixelTransformDraft {
  source:ImageDocumentSnapshot
  frame:string
  layer:string
  rotation:string
  scaleX:string
  scaleY:string
  coverage?:PreparedImageCoverage
}
interface Gesture { pointer:number; source:ImageDocumentSnapshot; frame:string; layer:string; mask:boolean; start:ImagePoint; end?:ImagePoint; snaps?:readonly Guide[]; matrix:Matrix2D; tool:ImageTool; stroke?:ImageStroke; lasso?:LassoPath; delta?:{x:number;y:number}; selection?:ImageSelection;coverage?:PreparedImageCoverage;quickMask?:boolean;pixelExact?:boolean;copy?:boolean;scroll?:{x:number;y:number};client:{x:number;y:number} }

interface ImageCanvasProps {
  store: ImageDocumentStore; frame: string; selected: string; target: 'paint' | 'mask'; tool: ImageTool
  brush: ImageBrushSettings; tolerance: number; wandSoftness?: number; wandConnectivity?: 4 | 8; pixelExact?: boolean
  snap: SnapSettings; images: ReadonlyMap<string, CanvasImageSource>; zoom: number; onZoom(n: number): void
  onion: boolean; maskView: boolean; onBusy(b: boolean): void; onError(s: string): void
  clipboardShortcut: Ref<ImageClipboardShortcut>; uvGuide?: string; onComposite?(canvas: HTMLCanvasElement): void
  disabled?: boolean; sourcesReady?:boolean; previewDocument?: LayeredImageDocument; onSelectionControls?(value: ImageSelectionControls | null): void
  sample?: ImageViewportSample
  repeat?: boolean
  repeatFrame?: { canvas: HTMLCanvasElement } | null
  rulers?: boolean
  guides?: boolean
  fitRef?: Ref<() => void>
  canvasTitle?: string
  canvasFilter?: string
  onPickColor?(color: string): void
  onTool?(tool: ImageTool): void
}
/** One pointer capture owns a transient recipe/move preview. Commit is one
 * source command on pointer-up; Escape/cancel/source changes discard it. Draw
 * is RAF-coalesced, independent of event frequency and ordinary scene history.
 * Native painting stays fixed-resolution; pan/zoom changes only CSS inspection. */
export function ImageCanvas({store,frame,selected,target,tool,brush,tolerance,wandSoftness=0,wandConnectivity=4,pixelExact=false,
  snap,images,zoom,onZoom,onion,maskView,onBusy,onError,clipboardShortcut,uvGuide,onComposite,disabled=false,sourcesReady=true,
  previewDocument,onSelectionControls,sample,repeat=false,repeatFrame=null,rulers=true,guides=true,fitRef,canvasTitle,canvasFilter,onPickColor,onTool}:ImageCanvasProps){
  const canvas=useRef<HTMLCanvasElement>(null),composite=useRef<HTMLCanvasElement|null>(null),gesture=useRef<Gesture|null>(null),raf=useRef<number|null>(null)
  const selectionOverlay=useRef<HTMLCanvasElement>(null)
  const coverageIds=useRef(new WeakMap<ImageCoverage,string>())
  const presentationJob=useRef<AbortController|null>(null)
  const pendingPresentation=useRef<((controller:AbortController)=>Promise<void>)|null>(null)
  const invalidatePresentation=()=>{
    pendingPresentation.current=null
    presentationJob.current?.abort()
  }
  const lastInteractivePaint=useRef(0)
  const spacePan=useRef(false)
  const [viewport,setViewport]=useState<HTMLDivElement|null>(null)
  const [selection,setSelection]=useState<ImageSelection|null>(null)
  const [selectionMode,setSelectionMode]=useState<ImageCoverageMode>('replace')
  const [quickMask,setQuickMask]=useState(false)
  const [polygon,setPolygon]=useState<readonly ImagePoint[]>([])
  const clipboardJob=useRef<AbortController|null>(null)
  const [guideDragging,setGuideDragging]=useState(false)
  const onGuideBusy=useCallback((value:boolean)=>{setGuideDragging(value);onBusy(value)},[onBusy])
  const [capturing,setCapturing]=useState(false)
  const [transform,setTransform]=useState<PixelTransformDraft|null>(null)
  const [contextMenu,setContextMenu]=useState<{x:number;y:number}>()
  const snapEngine=useMemo(()=>createImageSelectionSnap(snap),[snap])
  const canPaste=useSyncExternalStore(imageClipboard.subscribe,imageClipboard.getSnapshot,()=>false)
  const [tick,setTick]=useState(0),document=store.getSnapshot().document
  const [sampleCursor,setSampleCursor]=useState<{x:number;y:number}>()
  const aim=sampleCursor??{x:Math.floor(document.width/2),y:Math.floor(document.height/2)}
  useEffect(()=>{
    setSampleCursor(undefined)
    if(sample)canvas.current?.focus()
  },[sample])
  const coverageEnabled=document.schemaVersion===5
  const prepareCoverage=(coverage:ImageCoverage)=>{
    const prepared=prepareImageCoverage(coverage,coverageIds.current.get(coverage))
    coverageIds.current.set(coverage,prepared.assetId)
    return prepared
  }
  /** Fit the canvas into the scrollport, leaving the existing editing margin. */
  const fit=()=>{
    if(!viewport)return
    viewport.scrollTo(0,0)
    const tiles=repeat?3:1
    onZoom(Math.max(.125,Math.min(4,(viewport.clientWidth-96)/(document.width*tiles),(viewport.clientHeight-96)/(document.height*tiles))))
  }
  useImperativeHandle(fitRef,()=>fit)
  useEffect(()=>{
    fit()
    setSelection(null)
    setQuickMask(false)
    setPolygon([])
  },[document.id,viewport])
  useEffect(()=>{
    if(!viewport||!repeat)return
    viewport.scrollTo((viewport.scrollWidth-viewport.clientWidth)/2,(viewport.scrollHeight-viewport.clientHeight)/2)
  },[viewport,repeat,zoom])
  useEffect(()=>{if(tool!=='polygon')setPolygon([])},[tool])
  const raster=document.layers.find(layer=>layer.id===selected)
  const clipboardTarget=!quickMask&&target==='paint'&&raster?.kind==='raster'&&raster.visible&&!raster.locked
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
        Number(transform.scaleX)/100,Number(transform.scaleY)/100,transform.coverage?imageCoverageReference(transform.coverage,imageLayerMatrix(document,selected)):undefined)
      return change?{change,document:editImageDocument(document,change.edit)}:null
    }catch(error){return {error:error instanceof Error?error.message:String(error)}}
  },[document,frame,selected,selection,transform,transforming])
  const coverageRings=useMemo(()=>{
    if(!selection?.coverage)return
    const scratch=editorResourceBudget.reserve('scratch',selection.coverage.values.length*5)
    if(!scratch)return
    try{return imageCoverageRings(selection.coverage)}
    catch(error){if(!(error instanceof RangeError))throw error}
    finally{scratch.release()}
  },[selection?.coverage])
  useEffect(()=>()=>transform?.coverage?.release(),[transform?.coverage])
  useEffect(()=>{
    if(transform&&!transforming){setTransform(null);onBusy(false)}
  },[transform,transforming,onBusy])
  /** Validate again after PNG encoding so a replaced source cannot adopt a
   * stale edit. Publish the dependency and recipe in exactly one store step. */
  const commitPrepared=async(source:ImageDocumentSnapshot,prepared:PreparedImageCoverage,edit:ImageEdit,signal:AbortSignal)=>{
    if(source.assets.some(asset=>asset.id===prepared.assetId)){
      if(signal.aborted)return false
      if(source!==store.getSnapshot())throw new Error('Image source changed before the coverage edit could be applied.')
      store.edit(edit)
      return true
    }
    const saved=await saveImageCoverage(prepared,signal)
    try{
      if(signal.aborted)return false
      if(source!==store.getSnapshot())throw new Error('Image source changed before the coverage edit could be applied.')
      const next=editImageDocument(source.document,edit)
      store.commit(next,[...source.assets,saved.asset])
      return true
    }finally{saved.release()}
  }
  const queueCoverageEdit=async(source:ImageDocumentSnapshot,prepared:PreparedImageCoverage,edit:ImageEdit,after?:()=>void,keepPrepared=false)=>{
    if(clipboardJob.current){if(!keepPrepared)prepared.release();return}
    const controller=new AbortController()
    clipboardJob.current=controller;setCapturing(true);onBusy(true)
    try{if(await commitPrepared(source,prepared,edit,controller.signal))after?.()}
    catch(error){if(!controller.signal.aborted)onError(String(error))}
    finally{
      if(!keepPrepared)prepared.release()
      if(clipboardJob.current===controller){clipboardJob.current=null;setCapturing(false);onBusy(false)}
    }
  }
  const currentCoverage=()=>selection?imageSelectionCoverage(selection,document.width,document.height,pixelExact):null
  const selectCoverage=(coverage:ImageCoverage)=>setSelection(imageSelectionFromCoverage(combineImageCoverage(currentCoverage(),coverage,selectionMode)))
  const selectAll=()=>setSelection({x:0,y:0,width:document.width,height:document.height})
  /** Resolve transformed raw mask values without applying inspector density or
   * inversion. The pool owns the temporary readback through this operation. */
  const rawMaskCoverage=()=>{
    const surface=renderSurfacePool.acquire(document.width,document.height)
    try{
      new ImageDocumentRenderer().renderMask(surface.context,document,frame,images,selected)
      return alphaImageCoverage(surface.context.getImageData(0,0,document.width,document.height).data,document.width,document.height)
    }finally{surface.release()}
  }
  const fromSelection=(mode:Exclude<ImageCoverageMode,'subtract'>='replace')=>{
    if(!coverageEnabled||!raster||clipboardJob.current||gesture.current)return
    try{
      const source=store.getSnapshot(),original=raster.mask
      if(!selection&&!original){store.edit({kind:'mask',id:selected,action:'add'});return}
      const matrix=imageLayerMatrix(document,selected,true)
      const chosen=currentCoverage()??imageCoverage(document.width,document.height,1)
      const merged=original&&mode!=='replace'?combineImageCoverage(rawMaskCoverage(),chosen,mode):chosen
      const prepared=prepareCoverage(merged)
      const base=imageCoverageReference(prepared,matrix)
      const mask:ImageMask=original??{enabled:true,inverted:false,linked:true,feather:0,density:1,scope:'all',matrix:[1,0,0,1,0,0],cels:{}}
      const next:ImageMask=mask.scope==='all'?{...mask,base,allCel:undefined}
        :{...mask,frameBases:{...mask.frameBases,[frame]:base},cels:Object.fromEntries(Object.entries(mask.cels).filter(([key])=>key!==frame))}
      void queueCoverageEdit(source,prepared,{kind:'patchLayer',id:selected,patch:{mask:next}})
    }catch(error){onError(String(error))}
  }
  const loadMask=()=>{
    if(!coverageEnabled||!raster?.mask||clipboardJob.current||gesture.current)return
    try{selectCoverage(rawMaskCoverage())}catch(error){onError(String(error))}
  }
  const feather=async(sigma:number)=>{
    if(!coverageEnabled||clipboardJob.current||!selection)return
    const coverage=currentCoverage()
    if(!coverage)return
    const controller=new AbortController()
    clipboardJob.current=controller;setCapturing(true);onBusy(true)
    try{
      const next=await featherFloatSelection(coverage,sigma,controller.signal)
      if(!controller.signal.aborted)setSelection(imageSelectionFromCoverage(next))
    }catch(error){if(!controller.signal.aborted)onError(String(error))}
    finally{
      if(clipboardJob.current===controller){clipboardJob.current=null;setCapturing(false);onBusy(false)}
    }
  }
  const hasSelection=!!selection,canLoadMask=coverageEnabled&&!!raster?.mask
  const actions=useRef<Omit<ImageSelectionControls,'quickMask'|'mode'|'hasSelection'|'canLoadMask'>>(null!)
  actions.current={setMode:setSelectionMode,selectAll,deselect:()=>setSelection(null),fromSelection,loadMask,
    invert:()=>{if(coverageEnabled)setSelection(imageSelectionFromCoverage(invertImageCoverage(currentCoverage()??imageCoverage(document.width,document.height))))},
    feather:sigma=>{void feather(sigma)},
    toggleQuickMask:()=>{if(coverageEnabled&&!gesture.current&&!clipboardJob.current){if(!quickMask&&!selection)selectAll();setQuickMask(!quickMask)}}}
  useEffect(()=>{
    onSelectionControls?.({hasSelection,canLoadMask,mode:selectionMode,quickMask,
      setMode:mode=>actions.current.setMode(mode),selectAll:()=>actions.current.selectAll(),deselect:()=>actions.current.deselect(),
      invert:()=>actions.current.invert(),feather:sigma=>actions.current.feather(sigma),fromSelection:mode=>actions.current.fromSelection(mode),
      loadMask:()=>actions.current.loadMask(),toggleQuickMask:()=>actions.current.toggleQuickMask()})
  },[hasSelection,canLoadMask,selectionMode,quickMask,onSelectionControls])
  useEffect(()=>()=>onSelectionControls?.(null),[onSelectionControls])
  /** Clear the ephemeral transform. Apply publishes the same recipe shown by
   * preview, as a single undoable edit against the captured raster cel. */
  const finishTransform=(apply:boolean)=>{
    if(apply){
      if(!transforming||!transformPreview?.document)return
      if(transform?.coverage&&selection?.coverage){
        const {change}=transformPreview
        invalidatePresentation()
        void queueCoverageEdit(transform.source,transform.coverage,change.edit,()=>{
          setSelection(imageSelectionFromCoverage(transformImageCoverage(selection.coverage!,change.transform.invert())))
          setTransform(null);canvas.current?.focus({preventScroll:true})
        },true)
        return
      }
      try{store.commit(transformPreview.document);setSelection(transformPreview.change.bounds)}
      catch(error){onError(String(error));return}
    }
    invalidatePresentation()
    setTransform(null);onBusy(false);canvas.current?.focus({preventScroll:true})
  }
  /** Arm a separate transform draft from the current pixel selection. */
  const beginTransform=()=>{
    if(disabled||!clipboardTarget||!selection?.width||gesture.current||clipboardJob.current||transforming)return
    try{
      onTool?.('transform')
      setTransform({source:store.getSnapshot(),frame,layer:selected,rotation:'0',scaleX:'100',scaleY:'100',
        coverage:selection.coverage&&prepareCoverage(selection.coverage)})
      onError('');onBusy(true)
    }catch(error){onError(String(error))}
  }
  const redraw=()=>{
    if(raf.current!==null)return
    const paint=(time:number)=>{
      if(coverageEnabled&&gesture.current?.stroke&&time-lastInteractivePaint.current<40){raf.current=requestAnimationFrame(paint);return}
      lastInteractivePaint.current=time;raf.current=null;setTick(n=>n+1)
    }
    raf.current=requestAnimationFrame(paint)
  }
  const cancel=()=>{invalidatePresentation();gesture.current?.coverage?.release();gesture.current=null;onBusy(false);redraw()}
  const movedSelection=(original:ImageSelection,delta:{x:number;y:number})=>original.coverage
    ?imageSelectionFromCoverage(transformImageCoverage(original.coverage,Matrix2D.translation(-Math.round(delta.x),-Math.round(delta.y))))
    :translateImageSelection(original,delta)
  /** Explicit pixel edit controls share the same recipe/Undo path as dragging. */
  const movePixels=(delta:{x:number;y:number},copy=false)=>{
    if(disabled||guideDragging||gesture.current||clipboardJob.current||!selection)return
    try{if(target==='mask')throw new Error('Choose Paint image to move pixels. Masks retain their separate Move layer control.')
      const source=store.getSnapshot(),prepared=selection.coverage&&prepareCoverage(selection.coverage)
      try{
        const edit=imagePixelMoveEdit(source.document,selected,frame,selection,delta,copy,prepared?imageCoverageReference(prepared,imageLayerMatrix(document,selected)):undefined)
        if(edit&&prepared){void queueCoverageEdit(source,prepared,edit,()=>setSelection(movedSelection(selection,delta)));return}
        prepared?.release()
        if(edit){store.edit(edit);setSelection(movedSelection(selection,delta))}
      }catch(error){prepared?.release();throw error}
    }catch(error){onError(String(error))}
  }
  const deletePixels=()=>{
    if(disabled||guideDragging||gesture.current||clipboardJob.current||quickMask||!selection)return
    fillPixels('erase',selection,1)
  }
  /** Build one fill/erase recipe on the selected raster or mask target. */
  const fillEdit=(mode:'paint'|'erase',rect:ImageSelection|null,prepared?:PreparedImageCoverage,opacity=brush.opacity):ImageEdit=>{
    const mask=target==='mask',matrix=imageLayerMatrix(document,selected,mask)
    const clip=prepared?imageCoverageReference(prepared,matrix):rect?imageSelectionClip(rect,matrix.invert()):undefined
    return {kind:'operation',id:selected,frame,mask,operation:{kind:'fill',id:imageId(),mode,
      color:brush.color,opacity,...(clip?{clip}:{})}}
  }
  const fillPixels=(mode:'paint'|'erase',rect:ImageSelection|null,opacity=brush.opacity)=>{
    if(quickMask)return
    let prepared:PreparedImageCoverage|undefined
    try{
      const source=store.getSnapshot()
      if(rect?.coverage)prepared=prepareCoverage(rect.coverage)
      const edit=fillEdit(mode,rect,prepared,opacity)
      if(prepared){void queueCoverageEdit(source,prepared,edit);return}
      store.edit(edit)
    }catch(error){prepared?.release();onError(String(error))}
  }
  /** Publish captured pixels only after a successful Cut. A stale or failed
   * capture leaves both the previous clipboard and original pixels intact. */
  const copyPixels=async(cut:boolean)=>{
    if(disabled||guideDragging||transforming||gesture.current||clipboardJob.current||!clipboardTarget||!selection?.width)return
    const controller=new AbortController(),source=store.getSnapshot()
    clipboardJob.current=controller
    setCapturing(true);onBusy(true);onError('')
    try{
      const entry=await captureImageSelection(source.document,selected,frame,selection,images,controller.signal)
      let transferred=false
      try{
        if(controller.signal.aborted||store.getSnapshot()!==source)return
        if(cut){
          const prepared=selection.coverage&&prepareCoverage(selection.coverage)
          try{
            const edit=fillEdit('erase',{...entry.value.rect,path:selection.path},prepared||undefined,1)
            if(prepared){if(!await commitPrepared(source,prepared,edit,controller.signal))return}
            else store.edit(edit)
          }finally{prepared?.release()}
        }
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
  useEffect(()=>()=>{if(raf.current!==null)cancelAnimationFrame(raf.current);gesture.current?.coverage?.release()},[])
  useEffect(()=>{if(gesture.current&&(gesture.current.source!==store.getSnapshot()||gesture.current.frame!==frame))cancel()},[document,frame])
  const preview=():typeof document=>{
    if(transformPreview?.document)return transformPreview.document
    const g=gesture.current
    if(!g||g.quickMask||g.tool==='pan'||g.tool==='select'||g.tool==='ellipse'||g.tool==='lasso')return previewDocument??document
    if(g.stroke)return editImageDocument(g.source.document,{kind:'operation',id:g.layer,frame:g.frame,mask:g.mask,operation:g.stroke})
    const change=moveEdit(g);return change?editImageDocument(g.source.document,change):document
  }
  const paintingGesture=!!(gesture.current&&!gesture.current.quickMask&&(gesture.current.stroke||gesture.current.tool==='pixels'||gesture.current.tool==='move'))
  const renderTick=paintingGesture?tick:0
  const interactive=coverageEnabled&&(paintingGesture||!!transformPreview?.document||!!previewDocument)
  useEffect(()=>()=>{
    pendingPresentation.current=null
    presentationJob.current?.abort()
  },[document,frame,images,onion,maskView,target,selected,onComposite,quickMask,sourcesReady])
  useEffect(()=>{
    const targetCanvas=canvas.current
    if(!targetCanvas||!sourcesReady)return
    const render=async(controller:AbortController)=>{
      const doc=preview(),temporary=gesture.current?.coverage??(transforming?transform?.coverage:undefined)
      // An already published coverage asset outlives the temporary canvas.
      // Reusing it also keeps a committed frame independent of draft teardown.
      const sources=temporary&&!images.has(temporary.assetId)?new Map(images).set(temporary.assetId,temporary.canvas):images
      const viewedMask=maskView&&target==='mask'&&!quickMask?selected:undefined
      const renderer=new ImageDocumentRenderer()
      const quality=interactive?'interactive':'reference'
      const staged=renderSurfacePool.acquire(doc.width,doc.height)
      try{
        const ctx=staged.context
        if(viewedMask){ctx.fillStyle='#000';ctx.fillRect(0,0,doc.width,doc.height)}
        else if(onion){
          const at=doc.frames.indexOf(frame)
          for(const neighbor of [doc.frames[at-1],doc.frames[at+1]])if(neighbor){
            const surface=renderSurfacePool.acquire(doc.width,doc.height)
            try{
              await renderer.renderAsync(surface.context,doc,neighbor,sources,undefined,controller.signal,quality)
              ctx.save();try{ctx.globalAlpha=.18;ctx.drawImage(surface.canvas,0,0)}finally{ctx.restore()}
            }finally{surface.release()}
          }
        }
        await renderer.renderAsync(ctx,doc,frame,sources,viewedMask,controller.signal,quality)
        if(controller.signal.aborted)return
        if(onComposite&&(viewedMask||onion)){
          const surface=composite.current??=window.document.createElement('canvas')
          if(surface.width!==doc.width||surface.height!==doc.height){surface.width=doc.width;surface.height=doc.height}
          const clean=renderSurfacePool.acquire(doc.width,doc.height)
          try{
            await renderer.renderAsync(clean.context,doc,frame,sources,undefined,controller.signal,quality)
            if(controller.signal.aborted)return
            const output=surface.getContext('2d')!
            output.clearRect(0,0,doc.width,doc.height);output.drawImage(clean.canvas,0,0)
            onComposite(surface)
          }finally{clean.release()}
        }
        const output=targetCanvas.getContext('2d')!
        output.clearRect(0,0,doc.width,doc.height);output.drawImage(staged.canvas,0,0)
        if(!viewedMask&&!onion)onComposite?.(targetCanvas)
      }finally{staged.release()}
    }
    // A later gesture sample replaces the waiting sample. The active render
    // can still publish during a continuous stroke, even when it takes longer
    // than a RAF. Document/frame changes and cancellation invalidate both.
    pendingPresentation.current=render
    if(presentationJob.current)return
    const drain=async()=>{
      while(pendingPresentation.current){
        const next=pendingPresentation.current,controller=new AbortController()
        pendingPresentation.current=null
        presentationJob.current=controller
        try{await next(controller)}
        catch(error){if(!controller.signal.aborted)onError(error instanceof Error?error.message:String(error))}
        finally{presentationJob.current=null}
      }
    }
    void drain()
  },[document,frame,images,onion,maskView,target,selected,renderTick,onError,onComposite,transformPreview,transforming,previewDocument,quickMask,interactive,sourcesReady])
  useEffect(()=>{
    const ctx=selectionOverlay.current?.getContext('2d')
    if(!ctx)return
    const {width,height}=document
    const coverage=selection?.coverage??(quickMask&&selection?imageSelectionCoverage(selection,width,height,pixelExact):null)
    if(!coverage){ctx.clearRect(0,0,width,height);return}
    try{
      const data=ctx.createImageData(width,height)
      const color=quickMask?[240,65,89]:[115,179,255]
      for(let i=0;i<coverage.values.length;i++){
        const offset=i*4,coverageValue=coverage.values[i]
        data.data[offset]=color[0];data.data[offset+1]=color[1];data.data[offset+2]=color[2]
        data.data[offset+3]=Math.round(quickMask?142*(1-coverageValue):48*coverageValue)
      }
      ctx.putImageData(data,0,0)
    }catch(error){onError(error instanceof Error?error.message:String(error))}
  },[document.width,document.height,selection,quickMask,pixelExact,onError])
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
  const finishPolygon=()=>{
    const closed=imageLassoSelection(polygon,document.width,document.height)
    if(closed?.path)selectCoverage(rasterImageCoverage(document.width,document.height,{kind:'rings',rings:closed.path.rings},pixelExact))
    setPolygon([])
  }
  const finish=(event:React.PointerEvent)=>{
    const g=gesture.current;if(!g||g.pointer!==event.pointerId)return
    if(g.coverage)invalidatePresentation()
    gesture.current=null;onBusy(false)
    let transferred=false
    try{
      if(g.source!==store.getSnapshot()||g.frame!==frame)throw new Error('Image source changed during the gesture. Stroke cancelled.')
      if(g.tool==='select'||g.tool==='ellipse'||g.tool==='lasso'||g.tool==='pixels'){
        sampleSelection(g,point(event),{x:event.clientX,y:event.clientY},true)
      }
      if(g.tool==='select'||g.tool==='ellipse'){
        if(coverageEnabled)selectCoverage(rasterImageCoverage(document.width,document.height,
          {kind:g.tool==='ellipse'?'ellipse':'rect',start:g.start,end:g.end??g.start},g.pixelExact))
        else setSelection(imageSelectionFromDrag(g.start,g.end??g.start,document.width,document.height))
        return
      }
      if(g.lasso){
        const closed=imageLassoSelection(g.lasso.points(),document.width,document.height)
        if(coverageEnabled)selectCoverage(rasterImageCoverage(document.width,document.height,{kind:'rings',rings:closed?.path?.rings??[]},g.pixelExact))
        else setSelection(closed)
        return
      }
      if(g.quickMask&&g.stroke){
        setSelection(imageSelectionFromCoverage(paintImageCoverage(currentCoverage()??imageCoverage(document.width,document.height,1),g.stroke,g.pixelExact)))
        return
      }
      const change:ImageEdit|null=g.stroke?{kind:'operation',id:g.layer,frame:g.frame,mask:g.mask,operation:g.stroke}:moveEdit(g)
      if(change){
        const after=()=>{if(g.tool==='pixels'&&g.selection&&g.delta)setSelection(movedSelection(g.selection,g.delta))}
        if(g.coverage){transferred=true;void queueCoverageEdit(g.source,g.coverage,change,after)}
        else {store.edit(change);after()}
      }
    }catch(error){onError(String(error))}finally{if(!transferred)g.coverage?.release();redraw()}
  }
  /** Both click tools sample the active cel once. The wand stores a transient
   * document-space selection. Flood Fill records one cel-local clipped fill. */
  const sampleRegion=(mode:'wand'|'flood',seed:ImagePoint)=>{
    if(target!=='paint'||raster?.kind!=='raster'||!raster.visible||mode==='flood'&&raster.locked){
      throw new Error('Choose a visible raster layer. Unlock it to use Flood Fill.')
    }
    if(coverageEnabled){
      const coverage=sampleRasterCoverage(document,selected,frame,seed,tolerance,mode==='wand'?wandSoftness:0,wandConnectivity,images,
        mode==='flood'?currentCoverage()??undefined:undefined,mode==='flood')
      if(mode==='wand')selectCoverage(coverage)
      else{
        const prepared=prepareCoverage(coverage)
        if(!coverage.values.some(value=>value>0)){prepared.release();return}
        void queueCoverageEdit(store.getSnapshot(),prepared,{kind:'operation',id:selected,frame,mask:false,
          operation:{kind:'fill',id:imageId(),mode:'paint',color:brush.color,opacity:brush.opacity,clip:imageCoverageReference(prepared,Matrix2D.identity())}})
      }
      return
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
  const freehand=active?.lasso?.points()??(polygon.length?polygon:undefined)
  const outline=active?.tool==='select'||active?.tool==='ellipse'?imageSelectionFromDrag(active.start,active.end??active.start,document.width,document.height)
    :active?.tool==='pixels'&&active.selection?translateImageSelection(active.selection,active.delta??{x:0,y:0}):selection
  const definingShape=active?.tool==='select'||active?.tool==='ellipse'
  const rings=definingShape?undefined:coverageRings
    ? transformPreview?.change?coverageRings.map(ring=>ring.map(p=>transformPreview.change.transform.applyToPoint(p)))
      : active?.tool==='pixels'&&active.delta?coverageRings.map(ring=>ring.map(p=>({x:p.x+Math.round(active.delta!.x),y:p.y+Math.round(active.delta!.y)})))
      : coverageRings
    : transformPreview?.change?.outline??outline?.path?.rings
  const selectionTransform=transformPreview?.change?.transform
    ??(active?.tool==='pixels'&&active.delta?Matrix2D.translation(Math.round(active.delta.x),Math.round(active.delta.y)):undefined)
  const tintTransform=selectionTransform&&`matrix(${selectionTransform.a},${selectionTransform.b},${selectionTransform.c},${selectionTransform.d},${selectionTransform.e*zoom},${selectionTransform.f*zoom})`
  const editableTarget=!!raster&&raster.visible&&!raster.locked&&(target==='mask'?!!raster.mask:raster.kind==='raster')
  const pixelActions:ImageMenuItem[]=[
    {label:selection?'Fill selection':'Fill layer',disabled:blocked||!editableTarget||quickMask,invoke:()=>fillPixels(tool==='erase'?'erase':'paint',selection)},
    {label:'Select all',disabled:blocked,invoke:selectAll},
    {label:'Deselect',disabled:blocked||!selection,invoke:()=>setSelection(null)},
    {label:'Cut',disabled:blocked||!clipboardTarget||!selection?.width,invoke:()=>void copyPixels(true)},
    {label:'Copy',disabled:blocked||!clipboardTarget||!selection?.width,invoke:()=>void copyPixels(false)},
    {label:'Paste',disabled:blocked||!clipboardTarget||!canPaste,invoke:pastePixels},
    {label:'Transform',disabled:blocked||!clipboardTarget||!selection?.width,invoke:beginTransform},
    {label:'Duplicate pixels',disabled:blocked||!clipboardTarget||!selection?.width,invoke:()=>movePixels({x:16,y:16},true)},
    {label:target==='mask'?'Mask selection':'Delete pixels',disabled:blocked||!editableTarget||!selection?.width,invoke:deletePixels},
  ]
  return <div className={styles.viewportFrame} data-rulers={rulers}>
    {canvasTitle && <span className={styles.canvasCaption}>{maskView&&target==='mask'&&!quickMask
      ? `Mask · ${raster?.name ?? ''}` : canvasTitle}</span>}
    <div className={styles.viewport} ref={setViewport}
      onContextMenu={e=>{
        e.preventDefault();e.stopPropagation()
        if(!blocked&&!sample)setContextMenu({x:e.clientX,y:e.clientY})
      }}
      onKeyUp={e=>{if(e.code==='Space')spacePan.current=false}}
      onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))spacePan.current=false}}
      onKeyDown={e=>{
    if(sample){
      if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();e.stopPropagation()
        if(e.key==='Escape')sample.cancel()
        else if(!disabled)sample.pick(aim.x,aim.y)
      }else{
        const offsets:Record<string,readonly [number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
        const offset=offsets[e.key]
        if(offset){e.preventDefault();e.stopPropagation();const step=e.shiftKey?10:1
          setSampleCursor({x:Math.max(0,Math.min(document.width-1,aim.x+offset[0]*step)),
            y:Math.max(0,Math.min(document.height-1,aim.y+offset[1]*step))})
        }
      }
      return
    }
    if(e.code==='Space'&&e.target===canvas.current&&!transforming){
      e.preventDefault();e.stopPropagation();spacePan.current=true;return
    }
    if(transforming){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finishTransform(false)}
      return
    }
    if(e.defaultPrevented||guideDragging||capturing||(e.target as HTMLElement).closest('input,select,textarea'))return
    if(!blocked&&!sample&&(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)){
      const bounds=canvas.current?.getBoundingClientRect()
      if(bounds){e.preventDefault();e.stopPropagation();setContextMenu({x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2})}
    }
    else if(e.key==='Escape'&&(gesture.current||quickMask||polygon.length||selection)){
      e.preventDefault();e.stopPropagation();if(gesture.current)cancel();else if(quickMask)setQuickMask(false);else if(polygon.length)setPolygon([]);else setSelection(null)
    }
    else if(e.key==='Enter'&&tool==='transform'){e.preventDefault();e.stopPropagation();beginTransform()}
    else if(e.key==='Enter'&&polygon.length){e.preventDefault();e.stopPropagation();finishPolygon()}
    else if(!disabled&&!gesture.current&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();e.stopPropagation();selectAll()}
    else if(!disabled&&!gesture.current&&selection&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();e.stopPropagation();deletePixels()}
    else if(!disabled&&!gesture.current&&selection&&tool==='pixels'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();e.stopPropagation();const step=e.shiftKey?10:1;movePixels({x:e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,y:e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0},e.altKey)
    }
  }}>
    <div className={styles.canvasArea}>
      <div className={repeat?styles.repeatGrid:undefined}
        style={repeat?{width:document.width*zoom*3,height:document.height*zoom*3}:undefined}>
      {repeat&&<ImageRepeatPreview frame={repeatFrame}/>}
      <div className={styles.canvasWrap} style={{width:document.width*zoom,height:document.height*zoom}}>
      <canvas ref={canvas} className={styles.canvas} width={document.width} height={document.height}
        style={{width:document.width*zoom,height:document.height*zoom,filter:canvasFilter,
          cursor:sample?'crosshair':tool==='pan'?'grab':tool==='zoom'?'zoom-in':tool==='move'||tool==='pixels'?'move':'crosshair'}}
        tabIndex={0} aria-label="Image painting canvas" aria-haspopup="menu"
        onPointerDown={e=>{
          if(disabled||guideDragging||transforming||e.button!==0&&e.button!==1||gesture.current||clipboardJob.current)return
          e.preventDefault();e.currentTarget.focus({preventScroll:true});onError('')
          if(sample&&e.button===0){const {x,y}=point(e);sample.pick(x,y);return}
          const active=e.button===1||spacePan.current?'pan':tool,source=store.getSnapshot(),layer=source.document.layers.find(l=>l.id===selected)
          if(active==='transform'){
            if(selection&&imageSelectionContains(selection,point(e)))beginTransform()
            return
          }
          if(active==='zoom'){onZoom(e.shiftKey?Math.max(.125,zoom/1.25):Math.min(8,zoom*1.25));return}
          if(active==='inspect'||(e.altKey&&['brush','erase','flood'].includes(active))){
            const at=point(e),x=Math.floor(at.x),y=Math.floor(at.y)
            if(x>=0&&y>=0&&x<document.width&&y<document.height){
              const backing=(maskView||onion)?composite.current??e.currentTarget:e.currentTarget
              const rgba=backing.getContext('2d')!.getImageData(x,y,1,1).data
              if(rgba[3])onPickColor?.('#'+[rgba[0],rgba[1],rgba[2]].map(value=>value.toString(16).padStart(2,'0')).join(''))
            }
            return
          }
          let prepared:PreparedImageCoverage|undefined
          try{
            if(quickMask&&!['pan','brush','erase'].includes(active))throw new Error('Use Brush or Eraser on Quick Mask.')
            if(active==='wand'||active==='flood'){sampleRegion(active,point(e));return}
            const selecting=['select','ellipse','lasso','polygon'].includes(active)
            if(!quickMask&&!selecting&&active!=='pan'&&(!layer||!layer.visible||layer.locked))throw new Error('Select a visible, unlocked layer.')
            if(active==='pixels'&&(target==='mask'||layer?.kind!=='raster'||!selection?.width))throw new Error('Select image pixels on a raster layer first. Pixel moves do not move masks or group composites.')
            const rawStart=point(e)
            const acquired=selecting
              ?snapImageSelectionRect(snapEngine,document,{...rawStart,width:0,height:0},zoom):undefined
            const start=acquired?{...rawStart,...acquired.point}:rawStart
            if(active==='polygon'){setPolygon(points=>[...points,start]);return}
            const matrix=quickMask||selecting||active==='pan'?Matrix2D.identity():imageLayerMatrix(document,selected,target==='mask').invert()
            if(active==='pixels'&&selection&&!imageSelectionContains(selection,start))throw new Error('Drag inside the selected pixels.')
            const local=matrix.applyToPoint(start)
            const drawing=active==='brush'||active==='erase'
            if(drawing&&!quickMask&&target==='mask'&&!layer?.mask)throw new Error('Add a mask first.')
            if(!quickMask&&selection?.coverage&&(drawing||active==='pixels'))prepared=prepareCoverage(selection.coverage)
            const clip=drawing&&!quickMask&&selection
              ?prepared?imageCoverageReference(prepared,matrix.invert()):imageSelectionClip(selection,matrix)
              :undefined
            const stroke:ImageStroke|undefined=drawing?{kind:'stroke',id:imageId(),mode:active==='erase'?'erase':'paint',...brush,...(clip?{clip}:{}),points:[{...local,pressure:start.pressure}]}:undefined
            gesture.current={pointer:e.pointerId,source,frame,layer:selected,mask:target==='mask',start,snaps:acquired?.guides,matrix,tool:active,stroke,lasso:active==='lasso'?new LassoPath(start,{x:e.clientX,y:e.clientY}):undefined,selection:selection??undefined,coverage:prepared,quickMask,pixelExact,copy:e.altKey,scroll:{x:viewport!.scrollLeft,y:viewport!.scrollTop},client:{x:e.clientX,y:e.clientY}}
            e.currentTarget.setPointerCapture(e.pointerId);onBusy(true);redraw()
          }catch(error){prepared?.release();onError(String(error));gesture.current=null}
        }}
        onPointerMove={e=>{
          const g=gesture.current;if(!g||g.pointer!==e.pointerId)return
          if(g.tool==='pan'){viewport!.scrollLeft=g.scroll!.x-(e.clientX-g.client.x);viewport!.scrollTop=g.scroll!.y-(e.clientY-g.client.y);return}
          const p=point(e)
          if(g.stroke){if(g.stroke.points.length>=4096){onError('Stroke reached 4096 samples. Release to commit, then continue.');return}
            const local=g.matrix.applyToPoint(p),last=g.stroke.points.at(-1)!
            if(Math.hypot(local.x-last.x,local.y-last.y)<.5)return
            g.stroke={...g.stroke,points:[...g.stroke.points,{...local,pressure:p.pressure}]}
          }else if(g.tool==='select'||g.tool==='ellipse'||g.lasso||g.tool==='pixels')sampleSelection(g,p,{x:e.clientX,y:e.clientY})
          else g.delta={x:p.x-g.start.x,y:p.y-g.start.y}
          redraw()
        }} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={()=>{if(gesture.current)cancel()}}
        onDoubleClick={()=>{if(tool==='polygon'&&polygon.length>=3)finishPolygon()}} />
      <div className={`${styles.outline} ${styles.selectionTint}`} aria-hidden="true">
        <canvas ref={selectionOverlay} width={document.width} height={document.height}
          style={{width:document.width*zoom,height:document.height*zoom,transform:tintTransform}} />
      </div>
      {uvGuide && <svg className={`${styles.outline} ${styles.uvGuide}`} viewBox="0 0 1 1" preserveAspectRatio="none" role="img" aria-label="UV layout overlay">
        <path d={uvGuide} fill="none" stroke="#071426" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        <path d={uvGuide} fill="none" stroke="#a0cefa" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>}
      {snap.grid.visible&&<ImageViewportGrid width={document.width} height={document.height}
        step={snap.grid.sizePx} inFront={!!snap.grid.inFront} color={snap.grid.color}/>}
      {sample&&<span className={styles.sampleCursor} aria-hidden="true"
        style={{left:(aim.x+.5)*zoom,top:(aim.y+.5)*zoom}}/>}
      {!quickMask&&(rings?.length||freehand?.length||outline&&!outline.coverage)?<svg className={styles.outline} width={document.width*zoom} height={document.height*zoom}
        viewBox={`0 0 ${document.width} ${document.height}`} aria-label="Paint selection">
        <g fill={definingShape?'#75b3ff26':'none'} stroke="#b9deff" strokeWidth="1.5" strokeDasharray="5 3">
          {freehand?<polyline points={freehand.map(point=>`${point.x},${point.y}`).join(' ')} vectorEffect="non-scaling-stroke"/>
            :rings?<path d={rings.map(ring=>`M${ring.map(point=>`${point.x},${point.y}`).join(' L')} Z`).join(' ')} vectorEffect="non-scaling-stroke"/>
            :outline&&active?.tool==='ellipse'?<ellipse cx={outline.x+outline.width/2} cy={outline.y+outline.height/2}
              rx={outline.width/2} ry={outline.height/2} vectorEffect="non-scaling-stroke"/>
            :outline&&<rect x={outline.x} y={outline.y} width={outline.width} height={outline.height} vectorEffect="non-scaling-stroke"/>}
        </g>
      </svg>:null}
      {transforming&&transform&&selection&&canvas.current&&<ImageTransformHandles selection={selection}
        canvas={canvas.current} zoom={zoom} angle={Number(transform.rotation)||0} xPercent={Number(transform.scaleX)||100}
        yPercent={Number(transform.scaleY)||100} onScale={(x,y)=>setTransform(current=>current&&({...current,scaleX:String(x),scaleY:String(y)}))}
        onRotate={angle=>setTransform(current=>current&&({...current,rotation:String(angle)}))}/>}
    </div></div></div>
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
    {!transforming&&<div className={styles.canvasTools}>
      {polygon.length>0&&<button disabled={blocked||polygon.length<3} onClick={finishPolygon}>Close polygon</button>}
      {tool==='transform'&&<button type="button" disabled={blocked||!clipboardTarget||!selection?.width} onClick={beginTransform}>Start transform</button>}
      <ImageWorkspaceMenu label="Pixels" className={styles.canvasMenu} items={pixelActions}/>
      <button aria-label="Zoom out image" disabled={!!active} onClick={()=>onZoom(Math.max(.125,zoom/1.25))}>−</button><span>{Math.round(zoom*100)}%</span>
      <button aria-label="Zoom in image" disabled={!!active} onClick={()=>onZoom(Math.min(8,zoom*1.25))}>+</button>
      <button disabled={!!active} onClick={fit}>Fit</button>
      {interactive&&Math.max(document.width,document.height)>512&&<span role="status">Reduced-resolution preview</span>}
    </div>}
  </div>
    {contextMenu&&!blocked&&<ContextMenu {...contextMenu} label="Canvas actions" autoFocus
      onClose={()=>{setContextMenu(undefined);if(window.document.activeElement?.closest('[data-context-menu]'))canvas.current?.focus({preventScroll:true})}}
      items={[...pixelActions.map(item=>({kind:'action' as const,label:item.label,disabled:item.disabled,onSelect:item.invoke})),
        {kind:'separator'},{kind:'action',label:'Fit canvas',onSelect:fit}]}/>}
    {viewport&&canvas.current&&<ImageCanvasRulers viewport={viewport} canvas={canvas.current} document={document}
      store={store} zoom={zoom} snaps={active?.snaps} disabled={guideToolsDisabled} onBusy={onGuideBusy}
      rulers={rulers} guides={guides}/>}
  </div>
}
/** Parent-space placement delta, preserving the captured source transform and
 * independent mask affine. Does not reuse an evaluated preview as source. */
function moveEdit(g:Gesture):ImageEdit|null {
  if(g.tool==='pixels'&&g.selection&&g.delta)return imagePixelMoveEdit(g.source.document,g.layer,g.frame,g.selection,g.delta,g.copy,
    g.coverage?imageCoverageReference(g.coverage,g.matrix.invert()):undefined)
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
