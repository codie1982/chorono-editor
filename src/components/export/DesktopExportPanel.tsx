'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import type { PanelDefinition } from '@/components/dock/registry'
import styles from './DesktopExportPanel.module.css'
import { compositionExportFormats, type CompositionExportFormat } from '@/components/TopToolbar/exportMenuItems'
import { EmbeddedExportBusyContext } from './BaseExportDialog'

const groups = Array.from(new Set(compositionExportFormats.map(item => item.group)))

export const exportPanel: PanelDefinition = { id:'export2d', title:'Export', keepMounted:true, render:()=>null }

/** Move the same portal container between tab and native window. Never move
 * React's managed children individually or re-create a running output form. */
export function ExportPanelSlot({ surface }: { surface: HTMLDivElement | null }) {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const parent = slot.current
    if (!parent || !surface) return
    parent.appendChild(surface)
    return ()=>{ if (surface.parentNode===parent) surface.remove() }
  },[surface])
  return <div ref={slot} className="h-full min-h-0 min-w-0 flex-1 overflow-hidden" />
}

/** One 2D composition output owner. Detached panels use the child document
 * for overlays and keyboard events. The editor retains the scene and IPC.
 * Narrow docks and windows share the same ordered catalog and busy guard. */
export function DesktopExportPanel({ surface, owner, renderForm, busy, reportBusy, onClose }: {
  surface: HTMLDivElement
  owner: Document
  renderForm(format: CompositionExportFormat): ReactNode
  busy: boolean
  reportBusy(busy:boolean):void
  onClose(): void
}) {
  const [format, setFormat] = useState<CompositionExportFormat>('image')
  return createPortal(<PanelOwnerDocument.Provider value={owner}>
    <section aria-label="2D Export" className={styles.panel}
      onKeyDown={event=>{
        event.stopPropagation()
        if(event.key==='Escape'&&!event.defaultPrevented&&!busy)onClose()
      }}>
    <div className={styles.layout}>
      <strong className={styles.source}>2D Graphics · Export</strong>
      <label className={styles.picker}>
        Output format
        <select aria-label="Output format" disabled={busy} value={format} onChange={event => {
          const choice = compositionExportFormats.find(item => item.id === event.target.value)
          if (choice) setFormat(choice.id)
        }} className="min-h-9 rounded border border-slate-500 bg-slate-800 px-2">
          {groups.map(group => <optgroup key={group} label={group}>
            {compositionExportFormats.filter(item => item.group === group).map(item =>
              <option key={item.id} value={item.id}>{item.title}</option>)}
          </optgroup>)}
        </select>
      </label>
      <nav aria-label="Output formats" className={styles.navigation}>
        {groups.map(group => <div key={group} role="group" aria-label={group}>
          <p className="mb-1 px-2 text-[11px] font-semibold text-slate-300">{group}</p>
          {compositionExportFormats.filter(item => item.group === group).map(item =>
            <button type="button" key={item.id} disabled={busy} aria-pressed={format === item.id} onClick={() => setFormat(item.id)}
              className="block min-h-8 w-full rounded border border-transparent px-2 py-1 text-left text-xs hover:bg-slate-700 aria-pressed:border-sky-500 aria-pressed:bg-sky-950 focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-50">
              {item.title}
            </button>)}
        </div>)}
      </nav>
      <EmbeddedExportBusyContext.Provider value={reportBusy}>
        {renderForm(format)}
      </EmbeddedExportBusyContext.Provider>
    </div>
    </section>
  </PanelOwnerDocument.Provider>,surface)
}
