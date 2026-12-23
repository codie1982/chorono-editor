'use client'

import { useRef, type PointerEvent } from 'react'
import type { InputId } from '@/lib/model3d/face/helpers/source'
import type { ModelFaceSettings } from '@/lib/model3d/face/modelFaceSource'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Two-axis manual look on a mapped eye pair or a single eye. The host
 * keeps the original preview until commit. Escape, loss of pointer capture
 * and touch cancellation restore it without entering edit history. */
export function FaceLookPad({face, preview, commit, cancel}: {
  face: ModelFaceSettings
  preview(next: ModelFaceSettings): void
  commit(next: ModelFaceSettings): void
  cancel(original: ModelFaceSettings): void
}) {
  return <details>
    <summary>Look XY</summary>
    <p className={styles.muted}>Drag to preview. Release to apply. Escape cancels. For animated or wired values, edit the source.</p>
    <FaceXYPad face={face} preview={preview} commit={commit} cancel={cancel} label="Horizontal and vertical look"/>
    {(['eyeLookX','eyeLookY'] as const).map(key=><ModelNumber key={key} label={key} value={face.values[key]}
      min={-1} max={1} step={.01} resetValue={0}
      onChange={v=>preview({...face,values:{...face.values,[key]:v}})}/>)}
  </details>
}

/** Shared captured pointer gesture. The default look axes use -1..1.
 * Authored input pairs keep their native unit interval, positive Y up.
 * Preview and undo ownership stay with the caller. */
export function FaceXYPad({face,preview,commit,cancel,label,axes,disabled}:Parameters<typeof FaceLookPad>[0] & {
  label:string; axes?:readonly [InputId,InputId]; disabled?:boolean
}) {
  const drag = useRef<{face:ModelFaceSettings; id:number} | null>(null)
  const [horizontal, vertical] = axes ?? ['eyeLookX','eyeLookY'] as const
  const position = (v:number) => axes ? 2*v-1 : v
  const x = position(face.values[horizontal]), y = position(face.values[vertical])
  const clamp = (v:number) => Math.min(1, Math.max(-1,v))
  const sample = (e:PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (!start || start.id !== e.pointerId) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const unit = (v:number) => axes ? (clamp(v)+1)/2 : clamp(v)
    const values = {...start.face.values,[horizontal]:unit(2*(e.clientX-rect.left)/rect.width-1),
      [vertical]:unit(1-2*(e.clientY-rect.top)/rect.height)}
    return {...start.face,values}
  }
  const abort = () => {
    const start = drag.current
    drag.current = null
    if (start) cancel(start.face)
  }
  return <div role="group" aria-label={label} aria-disabled={disabled} tabIndex={disabled ? -1 : 0}
      className="relative mx-auto my-2 h-28 w-40 cursor-crosshair touch-none rounded border border-slate-600 bg-slate-950"
      onPointerDown={e=>{
        if (disabled || e.button || drag.current || e.currentTarget.closest('fieldset:disabled')) return
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = {id:e.pointerId,face}
        const next = sample(e)
        if (next) preview(next)
      }}
      onPointerMove={e=>{const next = sample(e); if (next) preview(next)}}
      onPointerUp={e=>{
        const next = sample(e)
        if (next && !disabled) { drag.current = null; commit(next) }
        else if (drag.current?.id === e.pointerId) abort()
      }}
      onKeyDown={e=>{if (e.key==='Escape' && drag.current) {e.stopPropagation(); abort()}}}
      onLostPointerCapture={abort} onPointerCancel={abort}>
      <span className="absolute inset-x-0 top-1/2 border-t border-slate-700"/>
      <span className="absolute inset-y-0 left-1/2 border-l border-slate-700"/>
      <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-400"
        style={{left:(x+1)*50+'%',top:(1-y)*50+'%'}}/>
    </div>
}
