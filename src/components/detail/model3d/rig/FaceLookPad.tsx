'use client'

import { useRef, type PointerEvent } from 'react'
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
  const drag = useRef<{face:ModelFaceSettings; id:number} | null>(null)
  const {eyeLookX:x,eyeLookY:y} = face.values
  const clamp = (v:number) => Math.min(1, Math.max(-1,v))
  const sample = (e:PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (!start || start.id !== e.pointerId) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const values = {...start.face.values,eyeLookX:clamp(2*(e.clientX-rect.left)/rect.width-1),
      eyeLookY:clamp(1-2*(e.clientY-rect.top)/rect.height)}
    return {...start.face,values}
  }
  const abort = () => {
    const start = drag.current
    drag.current = null
    if (start) cancel(start.face)
  }
  return <details>
    <summary>Look XY</summary>
    <p className={styles.muted}>Drag to preview. Release to apply. Escape cancels. For animated or wired values, edit the source.</p>
    <div role="group" aria-label="Horizontal and vertical look" tabIndex={0}
      className="relative mx-auto my-2 h-28 w-40 cursor-crosshair touch-none rounded border border-slate-600 bg-slate-950"
      onPointerDown={e=>{
        if (e.button || drag.current || e.currentTarget.closest('fieldset:disabled')) return
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = {id:e.pointerId,face}
        const next = sample(e)
        if (next) preview(next)
      }}
      onPointerMove={e=>{const next = sample(e); if (next) preview(next)}}
      onPointerUp={e=>{
        const next = sample(e)
        if (next) { drag.current = null; commit(next) }
      }}
      onKeyDown={e=>{if (e.key==='Escape' && drag.current) {e.stopPropagation(); abort()}}}
      onLostPointerCapture={abort} onPointerCancel={abort}>
      <span className="absolute inset-x-0 top-1/2 border-t border-slate-700"/>
      <span className="absolute inset-y-0 left-1/2 border-l border-slate-700"/>
      <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-400"
        style={{left:(x+1)*50+'%',top:(1-y)*50+'%'}}/>
    </div>
    {(['eyeLookX','eyeLookY'] as const).map(key=><ModelNumber key={key} label={key} value={face.values[key]}
      min={-1} max={1} step={.01} resetValue={0}
      onChange={v=>preview({...face,values:{...face.values,[key]:v}})}/>)}
  </details>
}
