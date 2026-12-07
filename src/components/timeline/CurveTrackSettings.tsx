'use client'

import { useEffect, useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { assertCurveRange, type OutOfRangeSettings } from '@/lib/animation/out-of-range/types'
import { IDENTITY_BEZIER, type BezierTuple } from '@/lib/animation/timeWarp/types'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import { makeSetOutOfRangeCmd, makeUpdateTrackCurvesCmd } from '@/lib/editor/commands-track'
import type { TimelineAuthoringContext } from '@/lib/timeline/authoring/TimelineAuthoringContext'
import type { Track } from '@/lib/types'
import { useCurveCommandPreview } from './hooks/useCurveCommandPreview'

const behaviors = [
  ['constant', 'Constant'], ['linear', 'Linear'], ['cycle', 'Cycle'], ['loop', 'Loop'],
  ['pingPong', 'Ping Pong'], ['relativeRepeat', 'Relative Repeat'],
] as const
const curves = [['easeCurve', 'Ease Curve'], ['timeWarp', 'Retime Curve'], ['multiplierCurve', 'Multiplier Curve']] as const
type CurveFields = Pick<Track, 'easeCurve' | 'timeWarp' | 'multiplierCurve' | 'multiplierAmplitude'>
const field = 'rounded border border-slate-600 bg-slate-950 px-2 py-1 text-slate-100 focus-visible:outline focus-visible:outline-sky-400'

/** Edit the track-level range and optional Bézier signal curves. The native
 * modal keeps settings ephemeral until the user explicitly applies a preview. */
export function CurveTrackSettings({ channels, initialTarget, editor, timelineId, context, onClose }: {
  channels: readonly { track: Track; label: string }[]
  initialTarget: string
  editor: EditorStateReturn
  timelineId: string
  context?: TimelineAuthoringContext
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useNativeModal(dialog, 'select')
  const [target, setTarget] = useState(initialTarget)
  const [source, setSource] = useState(() => channels.find(channel => channel.track.target === target)!.track)
  const [range, setRange] = useState<OutOfRangeSettings>(() => rangeOf(source))
  const [signal, setSignal] = useState<CurveFields>(() => signalOf(source))
  const [rangeEdited, setRangeEdited] = useState(false)
  const [signalEdited, setSignalEdited] = useState(false)
  const [previewReady, setPreviewReady] = useState(false)
  const [error, setError] = useState('')
  const transaction = useCurveCommandPreview(editor)
  const close = useRef(onClose)
  close.current = onClose
  const documentSignal = useRef(editor.getDocumentSignal()).current
  useEffect(() => {
    const abort = () => close.current()
    documentSignal.addEventListener('abort', abort)
    return () => documentSignal.removeEventListener('abort', abort)
  }, [documentSignal])
  const resetPreview = () => { transaction.cancel(); setPreviewReady(false); setError('') }
  const changeRange = (patch: Partial<OutOfRangeSettings>) => {
    resetPreview(); setRange(previous => ({ ...previous, ...patch })); setRangeEdited(true)
  }
  const changeSignal = (patch: Partial<CurveFields>) => {
    resetPreview(); setSignal(previous => ({ ...previous, ...patch })); setSignalEdited(true)
  }
  const preview = () => {
    resetPreview()
    try {
      const timeline = editor.getCommittedScene().timelines.find(item => item.id === timelineId)
      if (!timeline || timeline.tracks.find(item => item.target === target) !== source) throw new Error('The source track changed. Reopen the settings.')
      const commands = []
      if (rangeEdited) {
        assertCurveRange(range, timeline.durationMs)
        commands.push(makeSetOutOfRangeCmd(timelineId, target, source.outOfRange, range, context))
      }
      if (signalEdited) {
        for (const [key] of curves) {
          const value = signal[key]
          if (!value) continue
          if (![value.cx1, value.cx2, value.cy1, value.cy2].every(item => Number.isFinite(item) && item >= 0 && item <= 1)) {
            throw new Error('Use Bézier control coordinates between 0 and 1.')
          }
        }
        if (signal.multiplierAmplitude !== undefined && (!Number.isFinite(signal.multiplierAmplitude) || signal.multiplierAmplitude < 0 || signal.multiplierAmplitude > 1)) {
          throw new Error('Use a multiplier amount between 0 and 1.')
        }
        commands.push(makeUpdateTrackCurvesCmd(timelineId, target, signalOf(source), signal, context))
      }
      transaction.show(makeBatchCmd('Edit Curve Timing', commands))
      setPreviewReady(true)
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const apply = () => {
    try { transaction.commit(); onClose() }
    catch (failure) { resetPreview(); setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  return <dialog ref={dialog} aria-labelledby="curve-track-settings-title" className="max-h-[90vh] w-[450px] max-w-[90vw] overflow-auto rounded border border-slate-600 bg-slate-900 p-4 text-xs text-slate-100 shadow-xl backdrop:bg-black/25"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <h2 id="curve-track-settings-title" className="mb-3 text-sm font-semibold">Curve Timing</h2>
    <label className="mb-3 flex flex-col gap-1">Channel
      <select className={field} value={target} onChange={event => {
        const next = channels.find(channel => channel.track.target === event.target.value)?.track
        if (!next) return
        resetPreview(); setTarget(next.target); setSource(next); setRange(rangeOf(next)); setSignal(signalOf(next))
        setRangeEdited(false); setSignalEdited(false)
      }}>{channels.map(channel => <option key={channel.track.target} value={channel.track.target}>{channel.label}</option>)}</select>
    </label>
    <fieldset className="grid grid-cols-2 gap-2 rounded border border-slate-600 p-2">
      <legend className="px-1">Out of Range</legend>
      {(['before', 'after'] as const).map(side => <label key={side} className="flex flex-col gap-1">{side === 'before' ? 'Before' : 'After'}
        <select className={field} value={range[side]} onChange={event => changeRange({ [side]: event.target.value })}>
          {behaviors.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>)}
      {([['rangeStartMs', 'Range start (ms)'], ['rangeEndMs', 'Range end (ms)'], ['loopBlendMs', 'Loop blend (ms)']] as const)
        .filter(([key]) => key !== 'loopBlendMs' || range.before === 'loop' || range.after === 'loop')
        .map(([key, label]) => <label key={key} className="flex min-w-0 flex-col gap-1">{label}
          <input className={field} type="number" step="any" min={0} placeholder="Automatic" value={numberValue(range[key] ?? NaN)}
            onChange={event => changeRange({ [key]: event.target.value === '' ? undefined : event.target.valueAsNumber })} />
        </label>)}
    </fieldset>
    {context?.kind !== 'content' && <div className="mt-3 space-y-2">
      {curves.map(([key, label]) => <fieldset key={key} className="rounded border border-slate-600 px-2 pb-2">
        <legend className="px-1"><label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={!!signal[key]} onChange={event => changeSignal({ [key]: event.target.checked ? IDENTITY_BEZIER : undefined })} />
          {label}
        </label></legend>
        {signal[key] && <div className="grid grid-cols-4 gap-2">
          {(['cx1', 'cy1', 'cx2', 'cy2'] as const).map((coordinate, index) => <label key={coordinate} className="flex min-w-0 flex-col gap-1">
            {['X1', 'Y1', 'X2', 'Y2'][index]}
            <input className={field} type="number" step=".01" min={0} max={1}
              value={numberValue(signal[key]![coordinate])} onChange={event => {
                const bezier: BezierTuple = { ...signal[key]!, [coordinate]: event.target.valueAsNumber }
                changeSignal({ [key]: bezier })
              }} />
          </label>)}
          {key === 'multiplierCurve' && <label className="col-span-2 flex min-w-0 flex-col gap-1">Amount
            <input className={field} type="number" step=".01" min={0} max={1}
              value={numberValue(signal.multiplierAmplitude ?? 1)} onChange={event => changeSignal({ multiplierAmplitude: event.target.valueAsNumber })} />
          </label>}
        </div>}
      </fieldset>)}
    </div>}
    {error && <p className="mt-3 text-red-300" role="alert">{error}</p>}
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" className={field} onClick={onClose}>Cancel</button>
      <button type="button" className={field} disabled={!rangeEdited && !signalEdited} onClick={preview}>Preview</button>
      <button type="button" className="rounded bg-blue-700 px-2 py-1 focus-visible:outline disabled:opacity-40"
        disabled={!previewReady} onClick={apply}>Apply</button>
    </div>
  </dialog>
}

function numberValue(value: number): string | number { return Number.isFinite(value) ? value : '' }
function rangeOf(track: Track): OutOfRangeSettings { return { before: 'constant', after: 'constant', ...track.outOfRange, version: 2 } }
function signalOf(track: Track): CurveFields {
  return { easeCurve: track.easeCurve, timeWarp: track.timeWarp, multiplierCurve: track.multiplierCurve, multiplierAmplitude: track.multiplierAmplitude }
}
