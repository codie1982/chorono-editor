'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Vector2 } from 'three'
import { downloadBlob } from '@/lib/export/raster/RasterExportEngine'
import { acquireFaceGeometryDownload } from '@/lib/model3d/face/geometry/faceGeometryDownload'
import { acquireRegionPreview, type RegionSnapshot } from '@/lib/model3d/face/regions/preview'
import { regionRoles } from '@/lib/model3d/face/regions/patch'
import { regionDefaults, regionIds, regionLabels, type FaceRegion, type RegionId } from '@/lib/model3d/face/regions/surface'
import { ModelNumber } from '../ModelNumber'
import { regionViewport } from './regionViewport'
import rig from './ModelRigTools.module.css'
import styles from './FaceRegions.module.css'

type View = ReturnType<typeof regionViewport>
type Preview = Awaited<ReturnType<typeof acquireRegionPreview>>
type Drag = {id:number; start:Vector2; end:Vector2}
const message = (error:unknown)=>error instanceof Error ? error.message : String(error)

/** Temporary local history owns at most 50 immutable brush snapshots. The
 * host draft stays untouched, even on Save. Closing discards this selection. */
export default function FaceRegions({snapshot,close}:{snapshot:RegionSnapshot;close():void}) {
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [active,setActive] = useState<RegionId|null>('eye.L')
  const [hidden,setHidden] = useState(false), [test,setTest] = useState(0)
  const [drag,setDrag] = useState<Drag>()
  const [history,setHistory] = useState<{steps:FaceRegion[][];at:number}>({steps:[[]],at:0})
  const [busy,setBusy] = useState(false), [replace,setReplace] = useState(false)
  const [error,setError] = useState(''), [notice,setNotice] = useState('')
  const [ready,setReady] = useState<{preview:Preview;view:View}>()
  const job = useRef<AbortController>()
  const regions = history.steps[history.at]
  const selected = regions.find(r=>r.id===active)
  const bindings = ready?.preview.value.instance.face?.morphs
  const conflicts = regions.flatMap(r=>regionRoles(r.id)).filter(role=>bindings?.[role])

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
    try {ready?.view.show(regions,active,test,hidden)}
    catch (failure) {setError(message(failure))}
  },[ready,regions,active,test,hidden])

  /** A new drag replaces only its selected role. A cancelled drag is a no-op. */
  function change(next?:FaceRegion) {
    setHistory(({steps,at})=>{
      const rest = steps[at].filter(r=>r.id!==active)
      const stack = [...steps.slice(0,at+1),next ? [...rest,next] : rest].slice(-51)
      return {steps:stack,at:stack.length-1}
    })
    setNotice(''); setError(''); setHidden(false)
  }
  function step(by:number) {
    setHistory(h=>({...h,at:Math.max(0,Math.min(h.at+by,h.steps.length-1))}))
    setTest(0);setError('');setNotice('')
  }
  function choose(id:RegionId|null) {
    setActive(id);setTest(0);setHidden(false);setError('')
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
      const next = ready.view.pick(active,drag.start,point(event))
      const node = ready.preview.value.instance.nodes['n'+next.parent]
      if (node?.frozen || node?.visible===false) throw Error('Select an unlocked, visible mesh.')
      change(selected ? {...next,width:selected.width,height:selected.height,rotation:selected.rotation,
        shape:selected.shape,relief:selected.relief,color:selected.color,offset:selected.offset} : next)
    } catch (failure) {setError(message(failure))}
  }

  /** Download only after matching the original draft again. No stale or
   * partially generated project is delivered on cancellation or failure. */
  async function save() {
    if (!ready || !regions.length || job.current) return
    const controller = new AbortController()
    job.current = controller
    setBusy(true); setNotice(''); setError('')
    try {
      if (!snapshot.current()) throw Error('Reopen the updated model before saving.')
      const result = await acquireFaceGeometryDownload(ready.preview.value.scene,{regions,replace},controller.signal)
      try {
        if (controller.signal.aborted) return
        if (!snapshot.current()) throw Error('The draft changed. Reopen the updated model.')
        downloadBlob(result.value.blob,result.value.filename)
        setNotice('Open '+result.value.filename+' to animate these targets in Face Rig.')
      } finally {result.release()}
    } catch (failure) {
      if (!controller.signal.aborted) setError(message(failure))
    } finally {
      job.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return <dialog className={styles.dialog} aria-label="Face regions" ref={dialog}
    onCancel={event=>{event.preventDefault();close()}} onKeyDown={event=>{
      event.stopPropagation()
      if (event.key==='Escape') {event.preventDefault();close()}
      if (!busy && (event.ctrlKey||event.metaKey) && event.key.toLowerCase()==='z' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();step(event.shiftKey?1:-1)
      }
    }}>
    <header className={styles.bar}>
      <h2>Face Rig <span> / </span> Surface regions</h2>
      <button type="button" onClick={close}>{busy?'Cancel export':'Close'}</button>
    </header>
    <div className={styles.main}>
      <div className={styles.stage}>
        <div className={styles.bar}>
          <button type="button" aria-pressed={!active} disabled={!ready} onClick={()=>choose(null)}>Orbit</button>
          <button type="button" disabled={!ready} onClick={()=>ready?.view.fit()}>Fit</button>
          <button type="button" aria-pressed={hidden} disabled={!regions.length} onClick={()=>setHidden(!hidden)}>Original</button>
          <button type="button" disabled={busy || history.at===0} onClick={()=>step(-1)}>Undo</button>
          <button type="button" disabled={busy || history.at===history.steps.length-1} onClick={()=>step(1)}>Redo</button>
        </div>
        <div className={styles.viewport}>
          <canvas ref={canvas} aria-label="Face surface" style={{cursor:active?'crosshair':'grab'}}
            onPointerDown={start} onPointerUp={finish} onPointerCancel={()=>setDrag(undefined)}
            onPointerMove={event=>{if (drag?.id===event.pointerId) setDrag({...drag,end:point(event)})}}/>
          {drag && <div className={styles.ellipse} style={{left:Math.min(drag.start.x,drag.end.x),
            top:Math.min(drag.start.y,drag.end.y),width:Math.abs(drag.end.x-drag.start.x),height:Math.abs(drag.end.y-drag.start.y)}}/>}
          <span>{hidden?'Original':active?regionLabels[active]:'Orbit'}</span>
        </div>
        <p>{active?'Drag an ellipse or click to place. Redraw to move.':'Drag to rotate.'} Scroll to zoom. Right-drag to pan.</p>
      </div>
      <fieldset disabled={!ready || busy} className={styles.settings}>
        <h3>Regions <span>{regions.length} / 7</span></h3>
        <div className={rig.modes}>{regionIds.map(id=><button type="button" key={id}
          aria-label={regionLabels[id]} aria-pressed={id===active} onClick={()=>choose(id)}>
          {regionLabels[id]}{regions.some(r=>r.id===id) && <span aria-hidden="true">✓</span>}</button>)}</div>
        {selected ? <RegionFields region={selected} change={change} test={test} setTest={setTest}/> :
          <p>Choose left and right from the character’s perspective. Place any combination of features on the rest model.</p>}
        {!!conflicts.length && <label><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>
          Replace existing bindings in the copy ({conflicts.join(', ')})</label>}
      </fieldset>
    </div>
    <footer className={styles.bar}>
      {error ? <p role="alert" className={rig.faceError}>{error}</p> :
        <p role="status">{notice || (busy?'Checking the new model…':!ready?'Preparing surface…':
          'New geometry is saved in a separate 3D project. Closing discards these placements.')}</p>}
      <button type="button" className={styles.save} disabled={busy || !ready || !regions.length} onClick={save}>Save face copy</button>
    </footer>
  </dialog>
}

/** Model-local proportions are percentages of the original ellipse. The
 * expression scrub is preview-only and does not set saved base weights. */
function RegionFields({region,change,test,setTest}:{
  region:FaceRegion;change(next?:FaceRegion):void;test:number;setTest(value:number):void
}) {
  const {id} = region, defaults = regionDefaults(id)
  const shape = id.startsWith('eye') ? 'Iris size' : id.startsWith('brow') ? 'Arch' : 'Smile curve'
  const fields = [['width','Width',25,220],['height','Height',25,220],['rotation','Tilt',-180,180],
    ['offset','Lift',-50,100],['relief','Depth',10,260],['shape',shape,0,180]] as const
  const label = id.startsWith('eye') ? 'Blink' : id==='mouth' ? 'Open · AA' : id.startsWith('brow') ? 'Raise' : 'Puff'
  return <div className={styles.fields}>
    <h3>{regionLabels[id]} <span>n{region.parent}</span></h3>
    {fields.map(([key,name,min,max])=>key==='shape' && id.startsWith('cheek') ? null :
      <ModelNumber key={key} label={name} unit={key==='rotation'?'°':'%'} value={region[key]} min={key==='shape'&&label==='Blink'?30:min}
        max={max} step={1} resetValue={defaults[key]} onChange={v=>change({...region,[key]:v})}/>)}
    <label>Tint<input type="color" aria-label="Tint" value={region.color} onChange={e=>change({...region,color:e.target.value})}/></label>
    <ModelNumber label={label} value={test} resetValue={0} min={0} max={100} unit="%" step={1} onChange={setTest}/>
    <div className={rig.modes}>
      <button type="button" aria-pressed={test>0} onClick={()=>setTest(test>0 ? 0 : 100)}>{test>0?'Neutral':'Test '+label}</button>
      <button type="button" onClick={()=>{change({...region,...defaults});setTest(0)}}>Reset shape</button>
      <button type="button" onClick={()=>{change();setTest(0)}}>Remove</button>
    </div>
  </div>
}
