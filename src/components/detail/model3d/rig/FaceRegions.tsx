'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Vector2 } from 'three'
import { downloadBlob } from '@/lib/export/raster/RasterExportEngine'
import { acquireRegionPreview, nativeHelperProject, type RegionSnapshot } from '@/lib/model3d/face/regions/preview'
import { bindHelper, type FaceHelper, type HelperId } from '@/lib/model3d/face/helpers/source'
import { neutralFaceValues } from '@/lib/model3d/face/modelFaceSource'
import { ModelNumber } from '../ModelNumber'
import { regionViewport } from './regionViewport'
import rig from './ModelRigTools.module.css'
import styles from './FaceRegions.module.css'

type View = ReturnType<typeof regionViewport>
type Preview = Awaited<ReturnType<typeof acquireRegionPreview>>
type Drag = {id:number; start:Vector2; end:Vector2}
const message = (error:unknown)=>error instanceof Error ? error.message : String(error)

/** Edit a single helper on the original mesh. Redrawing moves the binding.
 * No preview weight is persisted. Cancel drops the entire local history. */
export default function FaceRegions({snapshot,initial,saveHelper,close}:{
  snapshot:RegionSnapshot;initial?:FaceHelper;saveHelper?(h:FaceHelper):void;close():void
}) {
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [active,setActive] = useState(true)
  const [weights,setWeights] = useState(true), [test,setTest] = useState(0)
  const [name,setName] = useState(initial?.name ?? '')
  const [drag,setDrag] = useState<Drag>()
  const [history,setHistory] = useState<{steps:(FaceHelper|undefined)[];at:number}>({steps:[initial],at:0})
  const [busy,setBusy] = useState(false), [count,setCount] = useState(0)
  const [error,setError] = useState(''), [notice,setNotice] = useState('')
  const [ready,setReady] = useState<{preview:Preview;view:View}>()
  const job = useRef<AbortController>()
  const selected = history.steps[history.at]
  useEffect(()=>{
    const element = dialog.current!, controller = new AbortController()
    element.showModal()
    let preview:Preview|undefined, view:View|undefined
    acquireRegionPreview(snapshot,controller.signal).then(result=>{
      if (controller.signal.aborted) {result.release();return}
      preview = result
      view = regionViewport(canvas.current!,result.value.root)
      setReady({preview,view})
    }).catch(reason=>{if (!controller.signal.aborted) setError(message(reason))})
    return ()=>{
      controller.abort()
      job.current?.abort()
      view?.dispose()
      preview?.release()
      element.close()
    }
  },[snapshot])
  useEffect(()=>{
    try {setCount(ready?.view.show(selected,active,test,weights) ?? 0)}
    catch (failure) {setCount(0);setError(message(failure))}
  },[ready,selected,active,test,weights])

  /** Keep the brush local until the host accepts an explicit bind. */
  function change(next:FaceHelper) {
    setHistory(({steps,at})=>{
      const stack = [...steps.slice(0,at+1),next].slice(-51)
      return {steps:stack,at:stack.length-1}
    })
    setNotice(''); setError('')
  }
  function step(by:number) {
    setHistory(h=>({...h,at:Math.max(0,Math.min(h.at+by,h.steps.length-1))}))
    setTest(0);setError('');setNotice('')
  }
  function point(event:PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return new Vector2(event.clientX-rect.left,event.clientY-rect.top)
  }
  function start(event:PointerEvent<HTMLCanvasElement>) {
    if (!ready || busy || !active || event.button!==0 || drag) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const p = point(event)
    setDrag({id:event.pointerId,start:p,end:p})
  }
  function finish(event:PointerEvent<HTMLCanvasElement>) {
    if (!drag || drag.id!==event.pointerId) return
    setDrag(undefined)
    if (!ready || busy || !active) return
    try {
      const next = ready.view.pick(drag.start,point(event))
      const node = ready.preview.value.instance.nodes[next.nodeId]
      if (node?.frozen || node?.visible===false) throw Error('Select an unlocked, visible mesh.')
      change({...defaults,...selected,...next})
    } catch (failure) {setError(message(failure))}
  }

  /** Imported helpers commit directly through the rig command. Native
   * objects require an evaluated snapshot in a portable project. */
  async function save() {
    if (!ready || !selected || !count || job.current || !name.trim()) return
    const controller = new AbortController()
    job.current = controller
    setBusy(true); setNotice(''); setError('')
    try {
      if (!snapshot.current()) throw Error('Reopen the updated model before saving.')
      const helper = {...selected,name:name.trim()}
      if (saveHelper) {saveHelper(helper);close();return}
      const id:HelperId = `helper_${crypto.randomUUID().replaceAll('-','')}`
      const face = bindHelper({morphs:{},values:neutralFaceValues()},id,helper)
      const result = await nativeHelperProject(ready.preview.value,face,controller.signal)
      try {
        if (controller.signal.aborted) return
        if (!snapshot.current()) throw Error('The draft changed. Reopen the updated model.')
        downloadBlob(result.value.blob,result.value.filename)
        setNotice('Open '+result.value.filename+' to create and wire controls.')
      } finally {result.release()}
    } catch (failure) {
      if (!controller.signal.aborted) setError(message(failure))
    } finally {
      job.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return <dialog className={styles.dialog} aria-label="Surface helper" ref={dialog}
    onCancel={event=>{event.preventDefault();close()}} onKeyDown={event=>{
      event.stopPropagation()
      if (event.key==='Escape') {event.preventDefault();close()}
      if (!busy && (event.ctrlKey||event.metaKey) && event.key.toLowerCase()==='z' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();step(event.shiftKey?1:-1)
      }
    }}>
    <header className={styles.bar}>
      <h2>Face Rig <span> / </span> Surface helper</h2>
      <button type="button" onClick={close}>{busy?'Cancel export':'Close'}</button>
    </header>
    <div className={styles.main}>
      <div className={styles.stage}>
        <div className={styles.bar}>
          <button type="button" aria-pressed={active} onClick={()=>setActive(true)}>Select</button>
          <button type="button" aria-pressed={!active} disabled={!ready} onClick={()=>setActive(false)}>Orbit</button>
          <button type="button" disabled={!ready} onClick={()=>ready?.view.fit()}>Fit</button>
          <button type="button" aria-pressed={weights} onClick={()=>setWeights(!weights)}>Weights</button>
          <button type="button" disabled={busy || history.at===0} onClick={()=>step(-1)}>Undo</button>
          <button type="button" disabled={busy || history.at===history.steps.length-1} onClick={()=>step(1)}>Redo</button>
        </div>
        <div className={styles.viewport}>
          <canvas ref={canvas} aria-label="Face surface" style={{cursor:active?'crosshair':'grab'}}
            onPointerDown={start} onPointerUp={finish} onPointerCancel={()=>setDrag(undefined)}
            onPointerMove={event=>{if (drag?.id===event.pointerId) setDrag({...drag,end:point(event)})}}/>
          {drag && <div className={styles.ellipse} style={{left:Math.min(drag.start.x,drag.end.x),
            top:Math.min(drag.start.y,drag.end.y),width:Math.abs(drag.end.x-drag.start.x),height:Math.abs(drag.end.y-drag.start.y)}}/>}
          <span>{active?count+' vertices':'Orbit'}</span>
        </div>
        <p>{active?'Drag an ellipse or click to place. Redraw to move.':'Drag to rotate.'} Scroll to zoom. Right-drag to pan.</p>
      </div>
      <fieldset disabled={!ready || busy} className={styles.settings}>
        <label className={styles.name}>Helper name
          <input type="text" value={name} maxLength={60} placeholder="Name this region" onChange={e=>setName(e.target.value)}/>
        </label>
        {selected ? <div className={styles.fields}>
          <h3>Influence <span>{selected.nodeId} · {selected.meshId}</span></h3>
          {fields.map(([key,label,min,max])=><ModelNumber key={key} label={label} unit="%" min={min} max={max}
            value={selected[key]} step={1} resetValue={defaults[key]} onChange={v=>change({...selected,[key]:v})}/>)}
          <p>Closure pulls both sides toward the horizontal centre. Negative values open the region. Motion uses the brush axes.</p>
          <ModelNumber label="Preview" value={test} min={0} max={100} unit="%" step={1} resetValue={0} onChange={setTest}/>
          <input type="range" aria-label="Preview weight" value={test} min={0} max={100} onChange={e=>setTest(e.target.valueAsNumber)}/>
          <button type="button" onClick={()=>setTest(test===100?0:100)}>{test===100?'Rest pose':'Full effect'}</button>
        </div> : <p>Drag over the existing mesh. Blue points follow slightly, red points follow fully.</p>}
      </fieldset>
    </div>
    <footer className={styles.bar}>
      {error ? <p role="alert" className={rig.faceError}>{error}</p> :
        <p role="status">{notice || (busy?'Checking the new model…':!ready?'Preparing surface…':
          'Only vertices on the selected mesh are affected. Preview is temporary.')}</p>}
      <button type="button" className={styles.save} disabled={busy || !ready || !count || !name.trim()} onClick={save}>
        {saveHelper ? 'Bind helper' : 'Save rig project'}</button>
    </footer>
  </dialog>
}

const defaults = {name:'',strength:100,falloff:45,close:100,x:0,y:0,z:0}
const fields = [['strength','Strength',1,100],['falloff','Falloff',1,100],['close','Closure',-100,100],
  ['x','Move X',-200,200],['y','Move Y',-200,200],['z','Move Z',-200,200]] as const
