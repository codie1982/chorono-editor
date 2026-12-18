'use client'

import { useEffect, useRef, useState } from 'react'
import { ModelMixer } from './ModelMixer'
import type { Timeline } from '@/lib/types'
import { detailButton } from '../DetailWorkspaceShell'
import type { ModelClipEditor } from '../ModelContentTimeline'

const clipName = (clip: Timeline) => (clip as Timeline & { name?: string }).name ?? 'Content clip'

/** Keep the optional two-clip preview in the existing Motion controls. The
 * destination, overlap and preview transport are transient editor state. */
export function ModelClipCrossfade({ model }: { model: ModelClipEditor }) {
  const [opened, setOpened] = useState(!!model.crossfade)
  const [toId, setToId] = useState('')
  const [ms, setMs] = useState(250)
  const { timeline, crossfade, durationMs, playback, editor } = model
  const start = useRef<HTMLButtonElement>(null), play = useRef<HTMLButtonElement>(null)
  const active = !!crossfade, wasActive = useRef(false)
  useEffect(() => {
    if (active) play.current?.focus()
    else if (wasActive.current) start.current?.focus()
    wasActive.current = active
  }, [active])
  if (!timeline) return null
  const alternatives = editor.scene.timelines.filter(item => item.id !== timeline.id)
  if (!alternatives.length) return null
  const destination = alternatives.find(item => item.id === toId) ?? alternatives[0]
  const max = Math.min(timeline.durationMs, destination.durationMs)
  const overlapMs = Math.min(ms, max)
  return <details className="shrink-0 border-b border-slate-700/70 px-3 py-1 open:pb-2" open={opened || active} onToggle={event => {
    const open = event.currentTarget.open
    setOpened(open)
    if (active && !open) model.endCrossfade()
  }}>
    <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-cyan-300">Crossfade</summary>
    {!active && <ModelMixer model={model}/>}
    {crossfade ? <div className="flex min-w-0 flex-wrap items-center gap-2 pt-1">
      <span className="min-w-0 break-words">{clipName(timeline)} → {clipName(crossfade.destination)}</span>
      <span className="text-slate-400">{crossfade.overlapMs} ms overlap</span>
      <button ref={play} type="button" className={detailButton} onClick={playback.handlePlayToggle}>{playback.isPlaying ? 'Pause crossfade' : 'Play crossfade'}</button>
      <input type="range" className="min-w-20 flex-1" aria-label="Crossfade time" min={0} max={durationMs} step="any"
        value={playback.currentTimeMs} aria-valuetext={`${Math.round(playback.currentTimeMs)} milliseconds`}
        onChange={event => { playback.handlePause(); playback.handleSeek(event.currentTarget.valueAsNumber) }} />
      <button type="button" className={detailButton} onClick={model.endCrossfade}>Exit crossfade</button>
    </div> : <div className="flex min-w-0 flex-wrap items-center gap-2 pt-1">
      <label className="flex items-center gap-1">Next clip
        <select className="max-w-40 rounded border border-slate-600 bg-slate-800 p-1" value={destination.id}
          onChange={event => setToId(event.currentTarget.value)}>
          {alternatives.map(item => <option key={item.id} value={item.id}>{clipName(item)}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1">Overlap (ms)
        <input type="number" className="w-20 rounded border border-slate-600 bg-slate-800 p-1"
          value={overlapMs} min={1} max={max} step="any"
          onChange={event => setMs(Math.min(max, Math.max(1, event.currentTarget.valueAsNumber || 1)))} />
      </label>
      <button ref={start} type="button" className={detailButton} onClick={() => model.startCrossfade(destination.id, overlapMs)}>Preview crossfade</button>
    </div>}
  </details>
}
