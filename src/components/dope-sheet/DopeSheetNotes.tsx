'use client'

import { useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { Timeline, TimelineMarker } from '@/lib/types'
import ScrubInput from '@/components/inputs/ScrubInput'
import { newMarker } from '@/lib/defaults'
import { makeAddMarkerCmd, makeDeleteMarkerCmd, makeUpdateMarkerCmd } from '@/lib/editor/commands-timeline'
import { boundedKeyTime } from '@/lib/timeline/authoring/keyTimePolicy'

const control = 'rounded border border-slate-600 bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-45'

/** Reuse Timeline markers as notes. Editing changes the active owner only, with
 * one history entry for the label and time together. Note times are local ms. */
export function DopeSheetNotes({ timeline, editor, playheadMs, frameMs, locked, onSeek }: {
  timeline: Timeline; editor: EditorStateReturn; playheadMs: number; frameMs: number
  locked: boolean; onSeek(timeMs: number): void
}) {
  const [selectedId, setSelectedId] = useState<string>()
  const markers = timeline.markers ?? []
  const selected = markers.find(note => note.id === selectedId) ?? markers[0]
  const addNote = () => {
    const timeMs = Math.max(0, Math.min(timeline.durationMs, playheadMs))
    const note = { ...newMarker(timeMs, 'Note'), id: `marker_${crypto.randomUUID()}` }
    editor.dispatchCommand(makeAddMarkerCmd(timeline.id, note))
    setSelectedId(note.id)
  }

  return <details className="shrink-0 border-b border-slate-700 px-2 py-1 text-xs text-slate-200">
    <summary className="w-fit cursor-pointer text-cyan-200">Notes{markers.length > 0 ? ` (${markers.length})` : ''}</summary>
    <div className="mt-1 flex flex-wrap items-start gap-1.5">
      <button type="button" className={control} disabled={locked} onClick={addNote}>Add Note at Playhead</button>
      {selected && <>
        <select aria-label="Timeline note" className={`${control} max-w-48`} value={selected.id}
          onChange={event => setSelectedId(event.target.value)}>
          {[...markers].sort((a, b) => a.timeMs - b.timeMs).map(note =>
            <option key={note.id} value={note.id}>{note.label.split('\n')[0]}</option>)}
        </select>
        <button type="button" className={control} onClick={() => onSeek(selected.timeMs)}>Go to Note</button>
        <NoteFields key={JSON.stringify([selected.id, selected.label, selected.timeMs])}
          note={selected} durationMs={timeline.durationMs} frameMs={frameMs} locked={locked}
          onApply={next => editor.dispatchCommand(makeUpdateMarkerCmd(timeline.id, selected.id,
            { label: selected.label, timeMs: selected.timeMs }, next))} />
        <button type="button" className={control} disabled={locked}
          onClick={() => editor.dispatchCommand(makeDeleteMarkerCmd(timeline.id, selected))}>Delete Note</button>
      </>}
    </div>
  </details>
}

function NoteFields({ note, durationMs, frameMs, locked, onApply }: {
  note: TimelineMarker; durationMs: number; frameMs: number; locked: boolean
  onApply(next: Pick<TimelineMarker, 'label' | 'timeMs'>): void
}) {
  const [text, setText] = useState(note.label), [timeMs, setTime] = useState(note.timeMs)
  const unit = frameMs ? 'frames' : 'ms', factor = frameMs || 1
  return <form className="flex max-w-full flex-wrap items-start gap-1.5" onSubmit={event => {
    event.preventDefault()
    if (!locked && text.trim()) onApply({ label: text.trim(), timeMs: boundedKeyTime(timeMs, durationMs) })
  }}>
    <textarea aria-label="Note text" className={`${control} min-w-36`} rows={1} maxLength={500} value={text}
      disabled={locked} onChange={event => setText(event.target.value)} />
    <label className="flex items-center gap-1">Time
      <span className="w-24"><ScrubInput fieldLabel={`Note time (${unit})`} value={+(timeMs / factor).toFixed(6)}
        step={frameMs ? 1 : 10} min={0} max={durationMs / factor} disabled={locked}
        onChange={value => setTime(Math.min(durationMs, value * factor))} /></span>
    </label>
    <button type="submit" className={control}
      disabled={locked || !text.trim() || text.trim() === note.label && timeMs === note.timeMs}>Save Note</button>
  </form>
}

/** Ruler flags seek to the existing note time without changing key selection or scope. */
export function DopeSheetNoteFlags({ markers, toX, onSeek }: {
  markers: readonly TimelineMarker[] | undefined; toX(timeMs: number): number; onSeek(timeMs: number): void
}) {
  return markers?.map(note => <button type="button" key={note.id}
    className="absolute top-0 z-20 h-2.5 w-2.5 -translate-x-1/2 rounded-sm border border-slate-950 focus-visible:outline-2 focus-visible:outline-cyan-300"
    style={{ left: toX(note.timeMs), backgroundColor: note.color ?? '#a78bfa' }}
    title={note.label} aria-label={`Go to note ${note.label}`}
    onPointerDown={event => event.stopPropagation()} onClick={() => onSeek(note.timeMs)} />)
}
