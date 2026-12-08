'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'

/** Edit a 2D event label at its selected time. The Timeline owner commits
 * the resulting command, and dismissing the dialog leaves its history intact. */
export function TimelineEventDialog({ name, timeMs, onSave, onDelete, onClose }: {
  name: string
  timeMs: number
  onSave(label: string): string | undefined
  onDelete?(): string | undefined
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [label, setLabel] = useState(name)
  const [error, setError] = useState<string>()
  useNativeModal(dialog, 'input')

  /** Submit a nonblank label through the source owner and display its error. */
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!label.trim()) return
    const failure = onSave(label.trim())
    if (failure) setError(failure)
  }

  return <dialog ref={dialog} aria-labelledby={titleId}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-gray-700 bg-gray-900 p-4 text-gray-100 shadow-2xl backdrop:bg-black/60"
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}
    onContextMenu={event => event.stopPropagation()}>
    <form className="grid gap-3" onSubmit={save}>
      <header>
        <h2 id={titleId} className="text-sm font-semibold">{onDelete ? 'Rename Timeline Event' : 'Add Timeline Event'}</h2>
        <p className="mt-1 text-xs text-gray-400">Time · {timeMs} ms</p>
      </header>
      <label className="grid gap-1 text-xs">
        Event name
        <input value={label} required
          className="w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
          onFocus={event => event.currentTarget.select()}
          onChange={event => { setLabel(event.currentTarget.value); setError(undefined) }} />
      </label>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      <footer className="flex flex-wrap justify-end gap-2">
        {onDelete && <button type="button" className="mr-auto rounded px-2 py-1.5 text-xs text-rose-300 hover:bg-gray-800"
          onClick={() => { const failure = onDelete(); if (failure) setError(failure) }}>Delete event</button>}
        <button type="button" className="rounded bg-gray-700 px-3 py-1.5 text-xs hover:bg-gray-600" onClick={onClose}>Cancel</button>
        <button type="submit" className="rounded bg-blue-600 px-3 py-1.5 text-xs hover:bg-blue-500 disabled:opacity-40" disabled={!label.trim()}>
          {onDelete ? 'Save name' : 'Add event'}
        </button>
      </footer>
    </form>
  </dialog>
}
