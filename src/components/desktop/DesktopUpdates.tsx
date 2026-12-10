'use client'

import { useEffect, useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'

export interface DesktopUpdateState {
  version: string
  phase: 'disabled' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'installing' | 'error'
  latest?: string
  notes?: string
  received?: number
  size?: number
  message?: string
}

interface DesktopUpdateBridge {
  status(): Promise<DesktopUpdateState>
  check(): Promise<void>
  install(version: string): Promise<void>
  onManualCheck(callback: () => void): () => void
  onState(callback: (state: DesktopUpdateState) => void): () => void
}

declare global {
  interface Window { choronoUpdates?: DesktopUpdateBridge }
}

/** Read one native status stream for both Home and the workspace notice.
 * Subscribe before the initial read so a late idle response cannot hide progress. */
export function useDesktopUpdates(version: string) {
  const [state, setState] = useState<DesktopUpdateState>({ version, phase: 'disabled' })
  const [manual, setManual] = useState(0)
  useEffect(() => {
    const api = window.choronoUpdates
    if (!api) return
    let current = true
    let received = false
    const unsubscribe = api.onState(next => {
      received = true
      if (current) setState(next)
    })
    const unsubscribeManual = api.onManualCheck?.(() => setManual(value => value + 1))
    void api.status().then(next => { if (current && !received) setState(next) }).catch(() => undefined)
    return () => { current = false; unsubscribe(); unsubscribeManual?.() }
  }, [])

  return {
    state, manual,
    check: () => {
      setManual(value => value + 1)
      void window.choronoUpdates?.check().catch(() => setState({ version, phase: 'error' }))
    },
  }
}

/** Present accessible status copy without exposing transport implementation. */
export function updateStatusText(state: DesktopUpdateState): string {
  switch (state.phase) {
    case 'disabled': return 'Updates are unavailable in this build.'
    case 'idle': return 'Check for a new version.'
    case 'checking': return 'Checking for updates…'
    case 'current': return 'Chorono Editor is up to date.'
    case 'downloading': return 'Downloading v' + state.latest + '… ' +
      Math.floor(100 * (state.received ?? 0) / (state.size || 1)) + '%'
    case 'ready': return 'Update v' + state.latest + ' is ready.'
    case 'installing': return 'Preparing to restart…'
    case 'error': return state.message || 'Could not check for updates.'
  }
}

/** Offer an explicit restart without interrupting editing or repeated prompts.
 * A native modal keeps keyboard and pointer focus while the project is saved. */
export function DesktopUpdateNotice({ state, manual, prepare }: {
  state: DesktopUpdateState
  manual: number
  prepare(): Promise<void>
}) {
  const [dismissed, dismiss] = useState<{ version: string; manual: number }>()
  const [review, openReview] = useState<string>()
  const ready = state.phase === 'ready' && state.latest
  const visible = ready && manual > 0 && !(dismissed?.version === ready && dismissed.manual === manual)
  if (review) return <UpdateReview key={review} state={state} version={review} prepare={prepare}
    onClose={() => { dismiss({ version: review, manual }); openReview(undefined) }} />
  if (!visible) return null
  return <aside aria-label="Editor update" className="fixed bottom-4 right-4 z-50 max-w-xs rounded-lg border border-slate-600 bg-slate-900 p-3 text-sm text-white shadow-xl">
    <p role="status">{updateStatusText(state)}</p>
    <div className="mt-2 flex gap-2">
      <button type="button" className="desktop-primary" onClick={() => openReview(ready)}>Review update…</button>
      <button type="button" onClick={() => dismiss({ version: ready, manual })}>Later</button>
    </div>
  </aside>
}

/** Confirm replacement of the application after durable workspace preparation. */
function UpdateReview({ state, version, prepare, onClose }: {
  state: DesktopUpdateState; version: string; prepare(): Promise<void>; onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const operation = useRef(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  useNativeModal(dialog, '[data-update-later]')
  const restart = async () => {
    if (operation.current) return
    operation.current = true
    setWorking(true)
    setError('')
    try {
      await prepare()
      await window.choronoUpdates?.install(version)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not prepare the restart.') }
    finally { operation.current = false; setWorking(false) }
  }
  return <dialog ref={dialog} aria-labelledby="editor-update-title"
    onCancel={event => { event.preventDefault(); if (!operation.current) onClose() }}
    onKeyDown={event => event.stopPropagation()}
    className="w-[min(32rem,90vw)] rounded-lg border border-slate-600 bg-slate-900 p-5 text-white backdrop:bg-black/60">
    <h2 id="editor-update-title" className="text-lg font-semibold">Restart to update to v{version}?</h2>
    <p className="mt-2 text-sm text-slate-200">Chorono will save your work before restarting.</p>
    {state.notes && <p className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap text-sm">{state.notes}</p>}
    {(error || state.message) && <p role="alert" className="mt-3 text-sm text-red-300">{error || state.message}</p>}
    {working && <p role="status" className="mt-3 text-sm">Preparing to restart…</p>}
    <div className="mt-5 flex justify-end gap-3">
      <button data-update-later type="button" disabled={working} onClick={onClose}>Later</button>
      <button type="button" className="desktop-primary" disabled={working || state.phase !== 'ready' || state.latest !== version} onClick={() => void restart()}>Save and restart</button>
    </div>
  </dialog>
}
