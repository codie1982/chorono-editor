'use client'

import { useEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { nextKfId } from '@/lib/defaults'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { Track } from '@/lib/types'
import type { TimelineAuthoringContext } from '@/lib/timeline/authoring/TimelineAuthoringContext'
import { makeReplaceCurveKeysCmd } from '@/lib/timeline/curveEditing'
import { curveGenerationBounds, generateCurveKeys, type CurveKeyGenerationOptions } from '@/lib/timeline/curveKeyGeneration'
import { useCurveCommandPreview } from '../hooks/useCurveCommandPreview'

interface Channel {
  track: Track
  label: string
}

interface Props {
  editor: EditorStateReturn
  timelineId: string
  channels: Channel[]
  context?: TimelineAuthoringContext
  selection: ReadonlySet<string>
  currentTimeMs: number
  onTimeChange(timeMs: number): void
  onApply(ids: Set<string>): void
  onClose(): void
}

function rangeFor(track: Track, selection: ReadonlySet<string>) {
  const selected = track.keyframes.filter(key => selection.has(key.id))
  const [first, last] = curveGenerationBounds(track)!
  if (selected.length < 2) return { startMs: first, endMs: last }
  return { startMs: Math.min(...selected.map(key => key.timeMs)), endMs: Math.max(...selected.map(key => key.timeMs)) }
}

/** Temporarily previews editable keys through the editor's existing gesture
 * transaction. The viewport and graph read the same sampled source. Closing
 * or changing parameters restores the exact baseline; Bake commits once. */
export default function GenerateCurveKeysDialog({ editor, timelineId, channels, context, selection, currentTimeMs, onTimeChange, onApply, onClose }: Props) {
  const [target, setTarget] = useState(channels.find(channel => channel.track.keyframes.some(key => selection.has(key.id)))?.track.target ?? channels[0].track.target)
  const [options, setOptions] = useState<CurveKeyGenerationOptions>(() => ({
    ...rangeFor(channels.find(channel => channel.track.target === target)!.track, selection),
    shape: 'sine', amplitude: 1, frequency: 1, phaseDegrees: 0, seed: 0, fps: 30, replaceInterior: false,
    formula: 'sin(2*pi*timeSec)',
  }))
  const [error, setError] = useState('')
  const [report, setReport] = useState<{ sampleCount: number; keyCount: number; removedCount: number }>()
  const dialog = useRef<HTMLDialogElement>(null)
  const generatedIds = useRef<string[]>([])
  const transaction = useCurveCommandPreview(editor)
  const signal = useRef(editor.getDocumentSignal()).current
  const close = useRef(onClose)
  close.current = onClose
  useNativeModal(dialog, 'select')
  useEffect(() => {
    const abort = () => close.current()
    signal.addEventListener('abort', abort)
    return () => signal.removeEventListener('abort', abort)
  }, [signal])

  const discard = () => {
    transaction.cancel()
    generatedIds.current = []
    setReport(undefined)
    setError('')
  }
  const setOption = <K extends keyof CurveKeyGenerationOptions>(key: K, value: CurveKeyGenerationOptions[K]) => {
    discard()
    setOptions(previous => ({ ...previous, [key]: value }))
  }
  const preview = () => {
    discard()
    try {
      const base = editor.getCommittedScene(), timeline = base.timelines.find(item => item.id === timelineId)
      const source = timeline?.tracks.find(track => track.target === target)
      if (!timeline || !source || options.endMs > timeline.durationMs) throw new Error('The selected channel or interval changed.')
      const result = generateCurveKeys(source, options, nextKfId)
      const replace = makeReplaceCurveKeysCmd(timelineId, source, result.track, context)
      const command: EditorCommand = { ...replace, label: 'Generate Curve Keys', execute: scene => {
        if (scene.timelines.find(item => item.id === timelineId)?.tracks.find(track => track.target === target) !== source) {
          throw new Error('The source curve changed. Refresh the preview.')
        }
        return replace.execute(scene)
      } }
      transaction.show(command)
      generatedIds.current = result.generatedIds
      setReport({ sampleCount: result.sampleCount, keyCount: result.generatedIds.length, removedCount: result.removedCount })
    } catch (failure) {
      discard()
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const apply = () => {
    try {
      transaction.commit()
      onApply(new Set(generatedIds.current))
      onClose()
    } catch (failure) {
      discard()
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const fieldClass = 'rounded border border-slate-600 bg-slate-950 px-2 py-1 text-slate-100 focus-visible:outline focus-visible:outline-sky-400'
  const fields = [
    ['startMs', 'Start (ms)'], ['endMs', 'End (ms)'], ['amplitude', 'Amplitude (channel units)'],
    ['frequency', 'Frequency (Hz)'], [options.shape === 'sine' ? 'phaseDegrees' : 'seed', options.shape === 'sine' ? 'Phase (°)' : 'Seed'],
    ['fps', 'Samples per second'],
  ] as const
  return <dialog ref={dialog} aria-labelledby="generate-curve-keys-title"
    className="w-[430px] max-w-[90vw] rounded border border-slate-600 bg-slate-900 p-4 text-xs text-slate-100 shadow-xl backdrop:bg-black/25"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <h2 id="generate-curve-keys-title" className="mb-3 text-sm font-semibold">Generate Keys</h2>
    <div className="grid grid-cols-2 gap-3">
      <label className="col-span-2 flex flex-col gap-1">Channel
        <select className={fieldClass} value={target} onChange={event => {
          const channel = channels.find(item => item.track.target === event.target.value)
          if (!channel) return
          discard(); setTarget(channel.track.target)
          setOptions(previous => ({ ...previous, ...rangeFor(channel.track, selection) }))
        }}>{channels.map(channel => <option value={channel.track.target} key={channel.track.target}>{channel.label}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1">Function
        <select className={fieldClass} value={options.shape} onChange={event => setOption('shape', event.target.value as CurveKeyGenerationOptions['shape'])}>
          <option value="sine">Sine</option><option value="noise">Noise</option><option value="expression">Expression</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">Interior keys
        <select className={fieldClass} value={options.replaceInterior ? 'replace' : 'keep'} onChange={event => setOption('replaceInterior', event.target.value === 'replace')}>
          <option value="keep">Keep Existing</option><option value="replace">Replace in Range</option>
        </select>
      </label>
      {fields.filter(([key]) => options.shape !== 'expression' || key === 'startMs' || key === 'endMs' || key === 'fps').map(([key, label]) => <label key={key} className="flex min-w-0 flex-col gap-1">{label}
        <input type="number" step={key === 'seed' ? 1 : 'any'} className={fieldClass} value={Number.isFinite(options[key]) ? options[key] : ''}
          onChange={event => setOption(key, event.target.valueAsNumber)} />
      </label>)}
      {options.shape === 'expression' && <label className="col-span-2 flex flex-col gap-1">Offset expression
        <input className={fieldClass} type="text" value={options.formula} spellCheck={false} maxLength={4096}
          onChange={event => setOption('formula', event.target.value)} />
        <span className="text-slate-300">Use timeMs, timeSec, timeNormalized and value.</span>
      </label>}
    </div>
    <p className="mt-3 text-slate-300">Adds an offset to the existing curve. Boundary values stay fixed.</p>
    {report && <div className="mt-3 space-y-2">
      <p role="status">{report.sampleCount} samples · {report.keyCount} generated keys · {report.removedCount} replaced</p>
      <label className="flex flex-col gap-1">Preview time ({Math.round(currentTimeMs)} ms)
        <input type="range" min={options.startMs} max={options.endMs} step="any"
          value={Math.max(options.startMs, Math.min(options.endMs, currentTimeMs))} onChange={event => onTimeChange(event.target.valueAsNumber)} />
      </label>
    </div>}
    {error && <p className="mt-3 text-red-300" role="alert">{error}</p>}
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" className={fieldClass} onClick={onClose}>Cancel</button>
      <button type="button" className={fieldClass} onClick={preview}>Preview</button>
      <button type="button" className="rounded bg-blue-700 px-2 py-1 focus-visible:outline disabled:opacity-40" disabled={!report} onClick={apply}>Bake to Keys</button>
    </div>
  </dialog>
}
