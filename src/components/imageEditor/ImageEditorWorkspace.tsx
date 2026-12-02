'use client'
import { useState,useRef,useEffect,useCallback,useMemo,useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { Asset } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { ImageDocumentStore,newImageDocument,editImageDocument,imageId,IMAGE_DOCUMENT_LIMITS,type ImageEdit,type LayeredImageDocument,type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { imageDocumentFromAsset,makeApplyImageDocumentCmd } from '@/lib/asset/imageDocument/sceneAdapter'
import { acquireImageDocumentSources,acquireImageDocumentRaster,acquireImageDocumentPackage,readImageDocumentPackage } from '@/lib/asset/imageDocument/output'
import { ImageHandler } from '@/lib/import/handlers/asset/ImageHandler'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import { assetSourcePool } from '@/lib/asset/sources'
import { downloadOutput } from '@/lib/export/resources'
import { frameAtTime } from '@/lib/frameSequence/frameMath'
import { assignedLayerImageId } from '@/lib/paint/layerImage'
import { STATIC_IMAGE_ACCEPT } from '@/lib/import/acceptFormats'
import { useSnapSettings } from '@/app/hooks/useSnapSettings'
import { ImageSnapControls } from './ImageSnapControls'
import { ImageCanvas,type ImageTool,type ImageBrushSettings,type ImageClipboardShortcut } from './ImageCanvas'
import { ImageLayerPanel } from './ImageLayerPanel'
import { ImageFrames } from './ImageFrames'
import styles from './imageEditor.module.css'

/** A single-frame consumer borrows composited draft pixels and adopts the
 * raster lease synchronously on Apply. The draft continues to own its sources. */
export interface ImageTextureBinding {
  name: string
  uvGuide: string
  partialGuide?: boolean
  statusLabel?: string
  preview?: ReactNode
  onComposite?(canvas: HTMLCanvasElement): void
  onApply(document: LayeredImageDocument, dependencies: Asset[], url: string, bytes: number): void
}

/** Scene entry and suggested new-image resolution in original document pixels. */
export interface LayerTextureTarget {
  id: string
  name: string
  width: number
  height: number
}

/** Scoped, accessible image source workspace. Main scene editing is suspended
 * by the modal keyboard boundary. Draft history/source leases are independent;
 * Apply validates the captured main document/revision and publishes one command.
 * Async jobs own source pins until settlement; unmount cancels stale publication.
 * A standalone host uses the same source/save/export path without a main scene. */
export function ImageEditorWorkspace({asset,assets=[],editor,onClose,onApplied,initial,binding,layerTarget,assetWorkspace=false}:{asset?:Asset;assets?:Asset[];editor?:EditorStateReturn;onClose:()=>void;onApplied?:(layerId?:string)=>void;initial?:ImageDocumentSnapshot;binding?:ImageTextureBinding;layerTarget?:LayerTextureTarget;assetWorkspace?:boolean}){
  const clipboardShortcut=useRef<ImageClipboardShortcut>(null)
  const [store]=useState(()=>{const draft=initial??imageDocumentFromAsset(asset,assets);return new ImageDocumentStore(draft.document,draft.assets)})
  const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot),doc=snapshot.document
  const [baseline]=useState(()=>editor?{revision:editor.getRevision(),document:editor.getDocumentSignal()}:null)
  const abort=useRef(new AbortController()),root=useRef<HTMLElement>(null),openInput=useRef<HTMLInputElement>(null),imageInput=useRef<HTMLInputElement>(null)
  const [selected,setSelected]=useState(() => doc.layers.findLast(layer => layer.kind === 'raster' && layer.visible && !layer.locked)?.id ?? doc.layers.at(-1)?.id ?? ''),[frame,setFrame]=useState(doc.frames[0]),[target,setTarget]=useState<'paint'|'mask'>('paint')
  const [tool,setTool]=useState<ImageTool>('brush'),[brush,setBrush]=useState<ImageBrushSettings>({size:24,opacity:1,flow:1,hardness:1,color:'#2288ee'})
  const snap=useSnapSettings({storageKey:'chorono.texture-viewport-grid.v1'})
  const rasterSnap=useMemo(()=>({
    ...snap.settings,grid:{...snap.settings.grid,sizePx:Math.round(snap.settings.grid.sizePx)},
  }),[snap.settings])
  const [tolerance,setTolerance]=useState(24)
  const [zoom,setZoom]=useState(1),[onion,setOnion]=useState(false),[maskView,setMaskView]=useState(false),[playing,setPlaying]=useState(false)
  const [pending,setPending]=useState(false),[gesture,setGesture]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true)
  const [images,setImages]=useState<ReadonlyMap<string,CanvasImageSource>>(new Map()),[confirm,setConfirm]=useState<'close'|'new'|null>(null),[newDialog,setNewDialog]=useState(!!layerTarget&&!asset)
  const [width,setWidth]=useState(layerTarget?.width??512),[height,setHeight]=useState(layerTarget?.height??512),[replace,setReplace]=useState(false),[addLayer,setAddLayer]=useState(!asset&&!assetWorkspace)
  const [showGuide,setShowGuide]=useState(true)
  const sharedUses=editor&&layerTarget&&asset?editor.committedScene.layers.filter(layer=>assignedLayerImageId(layer)===asset.id).length:0
  const cancelNew=()=>{if(layerTarget)onClose();else setNewDialog(false)}
  const report=useCallback((message:string)=>setError(message),[]),busy=pending||gesture||loading||playing
  useEffect(()=>{const controller=new AbortController();abort.current=controller;store.start();const before=window.document.activeElement as HTMLElement|null;root.current?.focus();return()=>{controller.abort();store.stop();before?.focus()}},[store])
  const ids=snapshot.assets.map(a=>a.id+':'+a.url).join('|')
  useEffect(()=>{
    const controller=new AbortController();let prepared:Awaited<ReturnType<typeof acquireImageDocumentSources>>|undefined
    setLoading(true)
    acquireImageDocumentSources(snapshot.document,snapshot.assets,controller.signal).then(result=>{if(controller.signal.aborted){result.release();return}prepared=result;setImages(result.images);setLoading(false);setError('')}).catch(cause=>{if(!controller.signal.aborted){setError(String(cause));setLoading(false)}})
    return()=>{controller.abort();prepared?.release()}
  },[ids,snapshot.assets])
  useEffect(()=>{if(!doc.frames.includes(frame))setFrame(doc.frames.at(-1)!);if(!doc.layers.some(l=>l.id===selected)){setSelected(doc.layers.at(-1)?.id??'');setTarget('paint')}},[doc,frame,selected])
  useEffect(()=>{
    if(!playing)return
    const start=performance.now(),index=doc.frames.indexOf(frame);let raf=0
    const tick=()=>{const current=(index+frameAtTime(performance.now()-start,0,{assetId:doc.id,columns:doc.frames.length,rows:1,frameCount:doc.frames.length,frameWidth:doc.width,frameHeight:doc.height,fps:doc.fps,loop:true}))%doc.frames.length;setFrame(doc.frames[current]);raf=requestAnimationFrame(tick)}
    raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf)
  // Frame selection changes during playback; the captured start index owns its clock.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[playing,doc.fps,doc.frames])
  const run=(edit:ImageEdit)=>{try{setError('');store.edit(edit);if(edit.kind==='addFrame')setFrame(store.getSnapshot().document.frames.at(-1)!)}catch(cause){setError(String(cause))}}
  const job=async(work:()=>Promise<void>)=>{if(pending||gesture)return;setPending(true);setError('');try{await work()}catch(cause){if(!abort.current.signal.aborted)setError(cause instanceof Error?cause.message:String(cause))}finally{if(!abort.current.signal.aborted)setPending(false)}}
  const save=()=>void job(async()=>{const output=await acquireImageDocumentPackage(doc,snapshot.assets,abort.current.signal);try{downloadOutput(output,b=>b,doc.name+'.choronoimage.json')}finally{output.release()}})
  const raster=(sheet=false,format:'png'|'webp'='png')=>void job(async()=>{const output=await acquireImageDocumentRaster(doc,snapshot.assets,{sheet,frame,format,signal:abort.current.signal});try{downloadOutput(output,r=>r.blob,doc.name+(sheet?'_sheet':'_frame')+'.'+format)}finally{output.release()}})
  const apply=()=>void job(async()=>{
    if(!binding&&(!editor||!baseline))return
    if(editor&&baseline&&(editor.getDocumentSignal()!==baseline.document||baseline.document.aborted||editor.getRevision()!==baseline.revision||editor.isTransactionActive()))throw new Error('The scene changed while this draft was open. Save this source and reopen it against the current scene.')
    const output=await acquireImageDocumentRaster(doc,snapshot.assets,{sheet:doc.frames.length>1,frame:doc.frames[0],signal:abort.current.signal})
    let source:ReturnType<typeof assetSourcePool.create>|undefined
    try{
      if(abort.current.signal.aborted||editor&&baseline&&(editor.getRevision()!==baseline.revision||editor.getDocumentSignal()!==baseline.document))throw new Error('The scene changed during image output. Draft was preserved.')
      source=assetSourcePool.create(output.value.blob)
      if(binding) binding.onApply(doc,snapshot.assets,source.url,output.value.blob.size)
      else if(editor){
        const result=makeApplyImageDocumentCmd(editor.getScene(),doc,snapshot.assets,source.url,output.value.blob.size,{replaceId:layerTarget||replace?asset?.id:undefined,addLayer:!layerTarget&&!assetWorkspace&&addLayer,targetLayerId:layerTarget?.id})
        editor.dispatchCommand(result.command);onApplied?.(result.layerId)
      }
      onClose()
    }finally{source?.release();output.release()}
  })
  const requestClose=()=>{if(busy){setError('Finish playback or the current operation first. Escape cancels a paint stroke.');return}store.dirty?setConfirm('close'):onClose()}
  return <section className={`${styles.workspace} ${assetWorkspace?styles.embedded:''}`} ref={root} role={assetWorkspace?'region':'dialog'} aria-modal={assetWorkspace?undefined:true} aria-label="Texture Mode editor" tabIndex={-1}
    onKeyDown={e=>{
      if(e.defaultPrevented){e.stopPropagation();return}
      if((e.target as HTMLElement).closest('input,select,textarea'))return
      if(!confirm&&!newDialog&&clipboardShortcut.current?.(e))e.preventDefault()
      else if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(!busy)save()}
      else if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(!busy)e.shiftKey?store.redo():store.undo()}
      else if(e.key==='Escape'){e.preventDefault();if(confirm)setConfirm(null);else if(newDialog)cancelNew();else requestClose()}
      else if(!busy&&!e.metaKey&&!e.ctrlKey){const tools:Record<string,ImageTool>={b:'brush',e:'erase',v:'move',h:'pan',r:'select',l:'lasso',w:'wand',g:'flood',m:'pixels'};if(tools[e.key.toLowerCase()])setTool(tools[e.key.toLowerCase()])}
      e.stopPropagation()
    }}>
    <header className={styles.header}>
      <button onClick={requestClose}>{layerTarget ? 'Back to scene' : assetWorkspace ? 'Texture Edit' : 'Back'}</button><strong className={styles.name} title={binding?.name}>{binding ? binding.name : 'Texture Mode'}</strong>
      <input aria-label="Image document name" type="text" key={doc.id+doc.name} defaultValue={doc.name} maxLength={200} onBlur={e=>{if(e.target.value!==doc.name)run({kind:'metadata',name:e.target.value})}}/>
      {layerTarget&&<span className={styles.textureMeta} title={layerTarget.name}>From {layerTarget.name}{asset&&sharedUses>1?` · ${sharedUses} layers use this image`:''}</span>}
      <span className={styles.grow}/>{!binding&&!layerTarget&&<><button disabled={busy} onClick={()=>store.dirty?setConfirm('new'):setNewDialog(true)}>New</button>
      <button disabled={busy} onClick={()=>openInput.current?.click()}>Open source</button></>}<button disabled={busy} onClick={save}>Save source</button>
      <button disabled={busy} onClick={()=>imageInput.current?.click()}>Import image</button>
      <button disabled={busy} onClick={()=>raster()}>PNG</button><button disabled={busy} onClick={()=>raster(false,'webp')}>WebP</button>{!binding&&!layerTarget&&<button disabled={busy} onClick={()=>raster(true)}>Sprite sheet</button>}
      {(editor||binding)&&<button className={styles.primary} disabled={busy} onClick={apply}>{binding?'Apply texture copy':layerTarget?'Apply & return':assetWorkspace?'Save as Asset':'Apply & return'}</button>}
    </header>
    <fieldset className={styles.tools} disabled={pending||gesture||loading}>
      <button disabled={!store.canUndo||playing} onClick={()=>store.undo()}>Undo</button><button disabled={!store.canRedo||playing} onClick={()=>store.redo()}>Redo</button>
      {(['brush','erase','select','lasso','wand','flood','pixels','move','pan'] as const).map(mode=>
        <button key={mode} aria-pressed={tool===mode} disabled={playing||target==='mask'&&['pixels','wand','flood'].includes(mode)}
          title={mode==='pixels'?'Drag selected image pixels. Alt-drag copies. Arrow keys move 1 px and Shift moves 10 px.':undefined}
          onClick={()=>setTool(mode)}>
          {({brush:target==='mask'?'Reveal mask':'Brush',erase:target==='mask'?'Hide mask':'Eraser',
            select:'Select',lasso:'Lasso',wand:'Magic Wand',flood:'Flood Fill',pixels:'Move pixels',move:'Move layer',pan:'Pan'})[mode]}
        </button>)}
      {(tool==='wand'||tool==='flood')&&<label>Tolerance
        <input aria-label="Color tolerance" disabled={playing} type="range" min={0} max={255} value={tolerance} onChange={event=>setTolerance(Number(event.target.value))}/>
        <output>{tolerance}</output>
      </label>}
      <label>Color<input aria-label="Brush color" type="color" disabled={target==='mask'||playing} value={brush.color} onChange={e=>setBrush({...brush,color:e.target.value})}/></label>
      <label>Size<input aria-label="Brush size" type="number" min={1} max={1024} value={brush.size} onChange={e=>{const size=Number(e.target.value);if(size>=1&&size<=1024)setBrush({...brush,size})}}/></label>
      {(['opacity','flow','hardness'] as const).map(k=><label key={k}>{k}<input aria-label={'Brush '+k} type="range" min={k==='flow'?.01:0} max={1} step={.01} value={brush[k]} onChange={e=>setBrush({...brush,[k]:Number(e.target.value)})}/></label>)}
      <ImageSnapControls snap={snap} disabled={busy}/>
      {!binding&&!layerTarget&&<label><input aria-label="Onion skin" type="checkbox" checked={onion} onChange={e=>setOnion(e.target.checked)}/>Onion</label>}
      {binding&&<label><input type="checkbox" checked={showGuide} onChange={e=>setShowGuide(e.target.checked)}/>{binding.partialGuide ? 'Partial UV guide' : 'UV guide'}</label>}
      <label><input aria-label="Show mask only" type="checkbox" checked={maskView} onChange={e=>setMaskView(e.target.checked)}/>Mask view</label>
    </fieldset>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <div className={binding?.preview ? `${styles.body} ${styles.boundBody}` : styles.body}>
      {binding?.preview}
      <ImageCanvas store={store} frame={frame} selected={selected} target={target} tool={tool} brush={brush} tolerance={tolerance} snap={rasterSnap} images={images} zoom={zoom} onZoom={setZoom} onion={onion} maskView={maskView} onBusy={setGesture} onError={report} uvGuide={showGuide ? binding?.uvGuide : undefined} onComposite={loading ? undefined : binding?.onComposite} clipboardShortcut={clipboardShortcut} disabled={pending||loading||playing||!!confirm||newDialog}/>
      <div style={{display:'flex',minHeight:0,flexDirection:'column',background:'var(--ie-panel)'}}>
        <ImageLayerPanel store={store} selected={selected} onSelect={setSelected} target={target} onTarget={value=>{setTarget(value);if(value==='mask')setTool('erase')}} disabled={busy} run={run}/>
        {editor&&<fieldset disabled={busy} style={{padding:12,borderTop:'1px solid var(--ie-border)'}}>
          {asset&&!layerTarget&&<label><input type="checkbox" aria-label="Update shared image asset" checked={replace} onChange={e=>setReplace(e.target.checked)}/>Update shared asset (all uses)</label>}
          {!assetWorkspace&&!layerTarget&&<label><input type="checkbox" aria-label="Add image to scene" checked={addLayer} onChange={e=>setAddLayer(e.target.checked)}/>Add to scene</label>}
          <p className={styles.note}>{asset&&layerTarget?'Apply updates this image wherever it is used.':'Editable layers are saved with the image asset.'}</p>
        </fieldset>}
      </div>
    </div>
    {!binding&&!layerTarget&&<><div className={styles.tools}>
      <button disabled={pending||gesture||loading} aria-pressed={playing} onClick={()=>setPlaying(v=>!v)}>{playing?'Stop':'Play sprite'}</button>
      <label>FPS<input aria-label="Sprite FPS" type="number" min={1} max={60} disabled={busy} value={doc.fps} onChange={e=>{const fps=Number(e.target.value);if(fps>=1&&fps<=60)run({kind:'metadata',fps})}}/></label>
      <span>Frame {doc.frames.indexOf(frame)+1} / {doc.frames.length}</span><span className={styles.note}>R select · M pixels · Alt-drag copy · V layer · Delete pixels · Esc cancel/deselect</span>
    </div>
    <ImageFrames document={doc} frame={frame} onFrame={setFrame} images={images} disabled={busy} run={run}/></>}
    <footer className={styles.status}><span>{doc.width} × {doc.height} px</span><span>{target==='mask'?'Layer mask · hide/reveal':'Image pixels'}</span><span>{pending?'Working…':loading?'Loading sources…':gesture?'Gesture preview':store.dirty?'Unsaved draft':'Source ready'}</span>{binding ? <span>{binding.statusLabel ?? 'Base Color · UV tile 1001'}</span> : <span>Fixed grid · {doc.fps} FPS</span>}</footer>
    <input ref={openInput} hidden type="file" accept=".json,.choronoimage" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void job(async()=>{const source=await readImageDocumentPackage(file,abort.current.signal);if(abort.current.signal.aborted)return;store.commit(source.document,source.assets);setFrame(source.document.frames[0]);setSelected(source.document.layers[0]?.id??'');setTarget('paint')})}}/>
    <input ref={imageInput} hidden type="file" accept={STATIC_IMAGE_ACCEPT} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void job(async()=>{
      const imported=await new ImageHandler().handle(file)
      try{if(abort.current.signal.aborted)return
        const asset=imported.assets[0],source=store.getSnapshot(),scale=Math.min(source.document.width/(asset.width??512),source.document.height/(asset.height??512))
        let next=editImageDocument(source.document,{kind:'addLayer',name:asset.name}),id=next.layers.at(-1)!.id
        next=editImageDocument(next,{kind:'operation',id,frame,mask:false,operation:{kind:'image',id:imageId(),assetId:asset.id,width:(asset.width??512)*scale,height:(asset.height??512)*scale}})
        store.commit(next,[...source.assets,asset]);setSelected(id);setTarget('paint')
      }finally{releaseImportSources(imported)}
    })}}/>
    {confirm&&<div className={styles.overlay}><div className={styles.dialog} role="alertdialog" aria-label="Unsaved image draft"><h2>Keep this draft?</h2><p>Save source or Apply to preserve editable layers before leaving.</p><div className={styles.row}><button autoFocus onClick={()=>setConfirm(null)}>Keep editing</button><button onClick={()=>{const action=confirm;setConfirm(null);if(action==='new')setNewDialog(true);else onClose()}}>Discard draft</button></div></div></div>}
    {newDialog&&<div className={styles.overlay}><form className={styles.dialog} aria-label="New image document" onSubmit={e=>{e.preventDefault();try{store.commit(newImageDocument(width,height,layerTarget?layerTarget.name+' image':undefined),[]);setNewDialog(false);setFrame(store.getSnapshot().document.frames[0]);setSelected(store.getSnapshot().document.layers[0].id);setTarget('paint')}catch(cause){setError(String(cause))}}}>
      <h2>{layerTarget?'New image canvas':'New image / sprite canvas'}</h2><label>Width<input autoFocus aria-label="New image width" type="number" min={1} max={IMAGE_DOCUMENT_LIMITS.dimension} value={width} onChange={e=>setWidth(Number(e.target.value))}/></label><label>Height<input aria-label="New image height" type="number" min={1} max={IMAGE_DOCUMENT_LIMITS.dimension} value={height} onChange={e=>setHeight(Number(e.target.value))}/></label>
      <p className={styles.note}>{layerTarget ? `Up to ${IMAGE_DOCUMENT_LIMITS.dimension} × ${IMAGE_DOCUMENT_LIMITS.dimension} px.` : `Static images up to ${IMAGE_DOCUMENT_LIMITS.dimension} px per side. Sprite frames up to ${IMAGE_DOCUMENT_LIMITS.animatedDimension} px per side.`}</p><div className={styles.row}><button type="button" onClick={cancelNew}>Cancel</button><button type="submit" className={styles.primary}>Create canvas</button></div>
    </form></div>}
  </section>
}
