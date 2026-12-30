'use client'

import { lazy, Suspense, useState } from 'react'
import type { RegionSnapshot } from '@/lib/model3d/face/regions/preview'
import type { ModelNodeInfo } from '@/lib/model3d/content/types'
import { hasFaceBinding, neutralFaceValues, type ModelFaceSettings } from '@/lib/model3d/face/modelFaceSource'
import { bindHelper, helperIds, inputIds, removeEndpoint, type HelperId, type InputId, type FaceHelper } from '@/lib/model3d/face/helpers/source'
import { FACE_LABELS, faceLabel } from '@/lib/model3d/animation/modelTrackPresentation'
import { boundModelFaceChannels, modelFaceValuePath, writeModelCharacterValue } from '@/lib/model3d/animation/modelCharacterPath'
import { matchFaceTargets } from '@/lib/model3d/face/faceRigTools'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import { FaceBoard } from './FaceBoard'
import { ModelWirePanel } from '../ModelWirePanel'
import type { useModelWireEditor } from '../useModelWireEditor'
import { ModelKeyButton } from '../ModelAnimationKeyContext'
import { ModelNumber } from '../ModelNumber'
import { detailButton } from '../../DetailWorkspaceShell'
import styles from '../ModelTaskWorkspace.module.css'
import rig from './ModelRigTools.module.css'

/** Offer only explicitly requested matching of existing imported targets. */
export function ModelFaceTools({ nodes,face,edit }: {
  nodes: readonly ModelNodeInfo[]; face: ModelFaceSettings; edit(value:ModelFaceSettings):void
}) {
  const match = matchFaceTargets(nodes,face)
  return <>
    {!!match.matched.length && <button type="button" className={detailButton}
      onClick={() => edit(match.settings)}>Match named targets ({match.matched.length})</button>}
    {!!match.ambiguous.length && <p className={styles.muted}>Choose ambiguous targets in Face bindings
      {' · '}{match.ambiguous.map(k => FACE_LABELS[k]).join(', ')}</p>}
  </>
}

const FaceRegions = lazy(()=>import('./FaceRegions'))
const empty:ModelFaceSettings = {morphs:{},values:neutralFaceValues()}

interface Host {
  instanceId:string
  face?:ModelFaceSettings
  save(face:ModelFaceSettings|null):void
  model:ModelClipEditor
  wires:ReturnType<typeof useModelWireEditor>
}

/** Open an isolated rest picker. Imported helpers are applied with one
 * undoable command. Native modifier stacks are captured in a new project. */
export function ModelFaceGeometry({readSource,disabled,host}:{
  readSource?():RegionSnapshot; disabled:boolean; host?:Host
}) {
  const [dialog,setDialog] = useState<{snapshot:RegionSnapshot;id?:HelperId}>()
  const [error,setError] = useState('')
  const face = host?.face ?? empty
  const open = (id?:HelperId)=>{
    try {setError('');if (readSource) setDialog({snapshot:readSource(),id})}
    catch (reason) {setError(reason instanceof Error ? reason.message : String(reason))}
  }
  const bind = (helper:FaceHelper)=>{
    const id:HelperId = dialog?.id ?? `helper_${crypto.randomUUID().replaceAll('-','')}`
    host!.save(bindHelper(face,id,{...helper,jawRange:face.helpers?.[id]?.jawRange}))
  }
  return <section className={styles.section} aria-label="Face helpers">
    <h3>Surface helpers</h3>
    <p className={styles.muted}>{host ? 'Select vertices on the existing mesh and adjust their influence.' :
      'Save the evaluated surface as a rig project. Open it to add controls. The modifier stack stays here.'}</p>
    <button className={detailButton} type="button" disabled={disabled || !readSource} onClick={()=>open()}>+ Add helper</button>
    {error && <p role="alert" className={rig.faceError}>{error}</p>}
    {host && <FaceInputs {...host} face={face} disabled={disabled} edit={open}/>}
    {dialog && <Suspense fallback={<p role="status">Opening surface…</p>}>
      <FaceRegions snapshot={dialog.snapshot} initial={dialog.id && face.helpers?.[dialog.id]}
        saveHelper={host ? bind : undefined} close={()=>setDialog(undefined)}/>
    </Suspense>}
  </section>
}

/** Independent input channels. Only the shared Wire graph can route them to
 * face weights. The normal model editor handles samples, keyframing and Undo. */
export function FaceInputs({instanceId,model,wires,face,save,disabled,edit}:Host & {
  face:ModelFaceSettings;disabled:boolean;edit(id:HelperId):void
}) {
  const [name,setName] = useState('')
  const [target,setTarget] = useState('')
  const path = (id:HelperId|InputId)=>modelFaceValuePath(instanceId,id)
  const add = (kind:'slider'|'button')=>{
    const id:InputId = `input_${crypto.randomUUID().replaceAll('-','')}`
    save({...face,inputs:{...face.inputs,[id]:{kind,name:name.trim()}},values:{...face.values,[id]:0}})
    setName('')
  }
  const remove = (id:HelperId|InputId)=>{
    const next = removeEndpoint(face,id)
    save(hasFaceBinding(next) ? next : null)
  }
  const linked = (id:HelperId|InputId)=>wires.unavailableTargets.has(path(id)) ||
    wires.data.wires?.connections.some(w=>w.source===path(id) || w.target===path(id))
  const sources = inputIds(face)
  const targets = boundModelFaceChannels(face).filter(k=>!k.startsWith('input_'))
  const hint = targets.find(k=>k===target) ?? targets[0]
  const valid = !!name.trim() && !sources.some(k=>face.inputs![k]!.name===name.trim()) && sources.length<64
  return <fieldset className={rig.tools} disabled={disabled}>
    {helperIds(face).map(id=>{
      const helper = face.helpers![id]!
      const gate = helper.jawRange
      const setRange = (jawRange:FaceHelper['jawRange'])=>save(bindHelper(face,id,{...helper,jawRange}))
      return <div className={rig.vectors} key={id}>
      <div className={rig.previewBar}>
      <button className={detailButton} type="button" onClick={()=>edit(id)}>{face.helpers![id]!.name} · Edit</button>
      <output>{Math.round(face.values[id]*100)}%</output>
      <button type="button" disabled={linked(id)} title="Disconnect wires and keys before removing" aria-label={'Remove '+face.helpers![id]!.name} onClick={()=>remove(id)}>Remove</button>
      </div>
      {face.jaw && <label><input type="checkbox" checked={!!gate}
        onChange={e=>setRange(e.target.checked ? {start:0,end:Math.max(1,Math.abs(face.jaw!.degrees))} : undefined)}/>
        Jaw corrective</label>}
      {gate && <>
        <ModelNumber label="Start" unit="°" value={gate.start} min={0} max={gate.end-.01} step={.1} resetValue={0}
          onChange={start=>setRange({...gate,start})}/>
        <ModelNumber label="Full" unit="°" value={gate.end} min={gate.start+.01} max={90} step={.1}
          onChange={end=>setRange({...gate,end})}/>
      </>}
    </div>})}
    <h3>Controls</h3>
    <label className={styles.field}>Control name
      <input className={rig.controlName} maxLength={60} value={name} placeholder="New control" onChange={e=>setName(e.target.value)}/>
    </label>
    <div className={rig.modes}>
      <button type="button" disabled={!valid} onClick={()=>add('slider')}>+ Add slider</button>
      <button type="button" disabled={!valid} onClick={()=>add('button')}>+ Add button</button>
    </div>
    <FaceBoard face={face} instanceId={instanceId} save={save} disabled={disabled} model={model} driven={wires.driven}
      renderInput={(id,compact)=>{
      const c = face.inputs![id]!, value = face.values[id], driven = wires.driven.has(path(id))
      const write = (v:number)=>model.updateLayer(writeModelCharacterValue(model.previewLayer,path(id),v))
      const assigned = wires.data.wires?.connections.filter(w=>w.enabled && w.source===path(id)).length ?? 0
      return <div className={rig.vectors} key={id}>
        {c.kind==='slider' ? <>
          <ModelNumber layout={compact?'column':'row'} disabled={driven} keyPath={path(id)} value={value} label={c.name} step={.01} min={0} max={1} resetValue={0} onChange={write}/>
          <input type="range" min={0} max={1} step={.01} value={value} aria-label={c.name} disabled={driven}
            onChange={e=>write(e.target.valueAsNumber)}/>
        </> : <div className="flex items-center gap-1">
          <button className={detailButton+' flex-1'} type="button" aria-pressed={value>=.5} disabled={driven}
          onClick={()=>write(value>=.5?0:1)}>{c.name}</button>
          <ModelKeyButton path={path(id)}/>
        </div>}
        <div className={rig.previewBar}>
          <span>{assigned ? assigned+' active' : 'Unconnected'} · {Math.round(value*100)}%</span>
          <button type="button" disabled={linked(id)} title="Disconnect wires and keys before removing"
            aria-label={'Remove '+c.name} onClick={()=>remove(id)}>Remove</button>
        </div>
      </div>
    }}/>
    <details className={rig.bindings}>
      <summary>Wire Parameters</summary>
      <div className={rig.bindingFields}>
        <p className={styles.muted}>Choose a face input as source and a helper or mapped channel as target.</p>
        {!!hint && <label className={styles.field}>Face target
          <select value={hint} onChange={e=>setTarget(e.target.value)}>
            {targets.map(k=><option key={k} value={k}>{faceLabel(face,k)}</option>)}
          </select>
        </label>}
      </div>
      <ModelWirePanel key={hint} data={wires.data} targetHint={hint && modelFaceValuePath(instanceId,hint)}
        disabled={wires.disabled} unavailableTargets={wires.unavailableTargets} onSave={wires.save} onRemove={wires.remove}/>
    </details>
  </fieldset>
}
