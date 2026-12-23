'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { faceBoardRows, pairFaceControls, type FaceBoardRow } from '@/lib/model3d/face/faceBoard'
import type { InputId } from '@/lib/model3d/face/helpers/source'
import type { ModelFaceSettings } from '@/lib/model3d/face/modelFaceSource'
import { modelFaceValuePath, writeModelCharacterValue } from '@/lib/model3d/animation/modelCharacterPath'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import { FaceXYPad } from './FaceLookPad'
import rig from './ModelRigTools.module.css'

interface BoardProps {
  face:ModelFaceSettings
  save(next:ModelFaceSettings):void
  model:ModelClipEditor
  instanceId:string
  disabled:boolean
  driven:ReadonlySet<string>
  renderInput(id:InputId,compact:boolean):ReactNode
}

/** Layout edits keep the original IDs, animation and Wire connections.
 * Both sources remain individually editable and keyable on an XY pad. */
export function FaceBoard(props:BoardProps) {
  const {face,save,renderInput} = props
  const [arrange,setArrange] = useState(false)
  const rows = faceBoardRows(face)
  if (!rows.length) return null
  const store = (board:FaceBoardRow[])=>save({...face,board})
  const move = (index:number,delta:number) => {
    const copy = rows.slice()
    copy.splice(index+delta,0,...copy.splice(index,1))
    store(copy)
  }
  return <section aria-label="Face board" className="min-w-0 space-y-2">
    <div className={rig.previewBar}>
      <strong>Face board</strong>
      <button type="button" aria-pressed={arrange} onClick={()=>setArrange(!arrange)}>{arrange?'Done':'Arrange'}</button>
    </div>
    <div className="grid grid-cols-2 gap-2">
      {rows.map(({input,y,half},index)=>{
        const source = face.inputs![input]!
        const options = rows.filter(row => row.input!==input && !row.y && face.inputs![row.input]!.kind==='slider')
        return <div key={input} className={'min-w-0 space-y-1 '+(half && !arrange?'':'col-span-2')}>
          {arrange && <div className="space-y-1 rounded border border-slate-700 p-1">
            <div className={rig.previewBar}>
              <button type="button" aria-label={'Move '+source.name+' up'} disabled={!index} onClick={()=>move(index,-1)}>↑</button>
              <button type="button" aria-label={'Move '+source.name+' down'} disabled={index===rows.length-1} onClick={()=>move(index,1)}>↓</button>
              {y ? <button type="button" onClick={()=>store(pairFaceControls(rows,input))}>Split XY</button> :
                <button type="button" onClick={()=>store(rows.map(row=>row.input===input ? {input,half:!half} : row))}>
                  {half?'Full width':'Half width'}
                </button>}
            </div>
            {[input,...(y?[y]:[])].map(id=>{
              const control = face.inputs![id]!
              return <input key={id+control.name} className={rig.controlName} aria-label={'Rename '+control.name}
                defaultValue={control.name} maxLength={60}
                onKeyDown={e=>{
                  if(e.key==='Escape') {e.currentTarget.value=control.name;e.stopPropagation()}
                  if(e.key==='Enter') {e.preventDefault();e.currentTarget.blur()}
                }}
                onBlur={e=>{
                  const name=e.target.value.trim()
                  if (!name || name===control.name || Object.values(face.inputs!).some(c=>c?.name===name)) {
                    e.target.value=control.name
                    return
                  }
                  save({...face,inputs:{...face.inputs,[id]:{...control,name}}})
                }}/>
            })}
            {!y && source.kind==='slider' && !!options.length && <select className="w-full" aria-label={'Pair '+source.name+' with Y'}
              value="" onChange={e=>store(pairFaceControls(rows,input,e.target.value as InputId))}>
              <option value="" disabled>Pair with Y slider…</option>
              {options.map(row=><option key={row.input} value={row.input}>{face.inputs![row.input]!.name}</option>)}
            </select>}
          </div>}
          {y && <BoardPad {...props} x={input} y={y}/>}
          {renderInput(input,!!half && !arrange)}
          {y && renderInput(y,false)}
        </div>
      })}
    </div>
    {arrange && <button type="button" onClick={()=>store([])}>Reset layout</button>}
  </section>
}

/** Prepare both coordinates against the entry frame. Commit both paths as
 * one command. A stale basis, lost capture or unmount cancels the preview. */
function BoardPad({model,face,instanceId,x,y,disabled,driven}:BoardProps & {x:InputId;y:InputId}) {
  const path = (id:InputId)=>modelFaceValuePath(instanceId,id)
  const locked = disabled || driven.has(path(x)) || driven.has(path(y))
  const start = useRef<{owner:ModelClipEditor; basis:ReturnType<ModelClipEditor['editor']['getCommittedScene']>} | null>(null)
  const cancel = () => {
    const entry = start.current
    start.current = null
    if (entry && entry.owner.editor.getCommittedScene()===entry.basis) entry.owner.editor.cancelTransaction()
  }
  useEffect(()=>cancel,[instanceId,x,y])
  useEffect(()=>{if(locked) cancel()},[locked])
  const apply = (next:ModelFaceSettings,commit:boolean)=>{
    if (locked) return cancel()
    if (!start.current) {
      if (commit || model.editor.isTransactionActive()) return
      model.playback.handlePause()
      model.editor.beginTransaction()
      start.current = {owner:model,basis:model.editor.getCommittedScene()}
    }
    const {owner,basis} = start.current
    if (!model.editor.isTransactionActive() || model.editor.getCommittedScene()!==basis) return cancel()
    try {
      const first=writeModelCharacterValue(owner.previewLayer,path(x),next.values[x])
      const layer=writeModelCharacterValue(first,path(y),next.values[y])
      const command=owner.commandForLayer(layer,basis)
      if (commit) {
        if (layer===owner.previewLayer) return cancel()
        model.editor.commitTransaction(command)
        start.current=null
      } else model.editor.previewTransaction(command.execute(basis))
    } catch (err) {
      cancel()
      model.setError(err instanceof Error ? err.message : String(err))
    }
  }
  return <FaceXYPad face={face} axes={[x,y]} label={face.inputs![x]!.name+' × '+face.inputs![y]!.name}
    disabled={locked} preview={value=>apply(value,false)} cancel={cancel} commit={value=>apply(value,true)}/>
}
