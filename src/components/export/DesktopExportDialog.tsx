'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { compositionExportFormats, type CompositionExportFormat } from '@/components/TopToolbar/exportMenuItems'
import { EmbeddedExportBusyContext } from './BaseExportDialog'

const groups = Array.from(new Set(compositionExportFormats.map(item => item.group)))

/** Own one desktop export window and its temporary format selection. Existing
 * forms own their jobs and report busy state to suspend format switches and
 * dismissal until the form's cancellation or completion has settled. */
export function DesktopExportDialog({ renderForm, documentSignal, onClose }: {
  renderForm(format: CompositionExportFormat): ReactNode
  documentSignal: AbortSignal
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [format, setFormat] = useState<CompositionExportFormat>('image')
  const [busy, setBusy] = useState(false)
  useNativeModal(dialog)
  useEffect(() => {
    documentSignal.addEventListener('abort', onClose)
    return () => documentSignal.removeEventListener('abort', onClose)
  }, [documentSignal, onClose])

  return <dialog ref={dialog} aria-labelledby={titleId}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[min(52rem,calc(100vw-2rem))] max-w-none overflow-auto rounded-lg border border-slate-600 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-slate-950/70"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!busy) onClose() }}
    onClick={event => { if (event.currentTarget === event.target && !busy) onClose() }}
    onKeyDown={event => event.stopPropagation()}>
    <header className="desktop-surface sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-700 bg-slate-900 px-4 py-2">
      <h2 id={titleId} className="text-sm font-semibold">Export</h2>
      <button type="button" aria-label="Close Export" disabled={busy} onClick={onClose}
        className="min-h-8 min-w-8 rounded text-lg hover:bg-slate-700 focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-40">×</button>
    </header>
    <div className="flex flex-col md:flex-row">
      <label className="flex flex-col gap-1 border-b border-slate-700 px-4 py-3 text-xs md:hidden">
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
      <nav aria-label="Output formats" className="hidden w-52 shrink-0 space-y-3 border-r border-slate-700 bg-slate-950/40 px-2 py-4 md:block">
        {groups.map(group => <div key={group} role="group" aria-label={group}>
          <p className="mb-1 px-2 text-[11px] font-semibold text-slate-300">{group}</p>
          {compositionExportFormats.filter(item => item.group === group).map(item =>
            <button type="button" key={item.id} disabled={busy} aria-pressed={format === item.id} onClick={() => setFormat(item.id)}
              className="block min-h-8 w-full rounded border border-transparent px-2 py-1 text-left text-xs hover:bg-slate-700 aria-pressed:border-sky-500 aria-pressed:bg-sky-950 focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-50">
              {item.title}
            </button>)}
        </div>)}
      </nav>
      <EmbeddedExportBusyContext.Provider value={setBusy}>
        {renderForm(format)}
      </EmbeddedExportBusyContext.Provider>
    </div>
  </dialog>
}
