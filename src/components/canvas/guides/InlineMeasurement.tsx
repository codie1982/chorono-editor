'use client'
import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import type { HelperSelection } from './HelperSelection'
import { MeasurementControls } from './MeasurementControls'

export interface InlineTarget { id:string; x:number; y:number; doc:Document }

/** Edit at the double-click position in CSS pixels. The portal stays inside
 * the originating window when the canvas is zoomed or panned. Focus and the
 * numeric draft belong to the current helper and display calibration. */
export function InlineMeasurement({ target, state, helper, close }: {
  target: InlineTarget; state:HelperSelection; helper:ViewportHelper; close():void
}) {
  const root=useRef<HTMLDivElement>(null)
  const {doc,x,y}=target
  useLayoutEffect(()=>{
    const el=root.current
    if (!el) return
    const dismiss=(event:PointerEvent)=>{if (!el.contains(event.target as Node)) close()}
    doc.addEventListener('pointerdown',dismiss,true)
    return ()=>doc.removeEventListener('pointerdown',dismiss,true)
  },[doc,close])
  useLayoutEffect(()=>{
    const input=root.current?.querySelector<HTMLInputElement>('input[type="text"]:not(:disabled)')
    input?.focus(); input?.select()
  },[target,state.calibration.unit,state.calibration.pixelsPerInch])
  return createPortal(<div role="dialog" aria-label="Edit measurement" data-editor-input-scope ref={root}
    className="fixed z-[300] grid gap-2 rounded border border-slate-500 bg-slate-900 p-3 text-xs text-white shadow-xl overflow-auto"
    style={{width:'min(310px,100vw - 16px)',maxHeight:'min(360px,100vh - 16px)',
      left:'clamp(8px,'+x+'px,100vw - 318px)',top:'clamp(8px,'+y+'px,100vh - 368px)'}}
    onPointerDown={event=>event.stopPropagation()} onKeyDownCapture={event=>{
      if (event.key==='Escape') { event.stopPropagation();event.preventDefault();close() }
    }}>
    <div className="flex items-center justify-between"><strong>Edit measurement</strong>
      <button type="button" onClick={close}>Close</button></div>
    <MeasurementControls state={state} helper={helper} close={close} />
  </div>,doc.body)
}
