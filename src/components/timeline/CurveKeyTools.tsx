'use client'

import { useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import ScrubInput from '@/components/inputs/ScrubInput'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { prepareDopeSheetEdit } from '@/lib/dope-sheet/timeOperations'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { KeyframeBatchOptions } from '@/lib/timeline/authoring/keyframeBatch'
import { makeCurveKeyframeChangesCmd, makeReplaceCurveKeysCmd } from '@/lib/timeline/curveEditing'
import { curveKeyChanges, simplifyCurveKeys, type CurveKeyTool } from '@/lib/timeline/curveKeyTools'
import { curveTangentChanges, type CurveTangentOptions, type CurveTangentPreset, type CurveTangentSide } from '@/lib/timeline/curveTangentTools'
import type { Track } from '@/lib/types'
import { useCurveCommandPreview } from './hooks/useCurveCommandPreview'

const timeTools = [['align', 'Align to Playhead'], ['slide', 'Slide Keys'], ['scale-keys', 'Scale Time'], ['soft-select', 'Soft Select Move']] as const
const valueTools = [['scale-value', 'Scale Value'], ['even-spacing', 'Even Spacing'], ['average', 'Average Values'],
  ['flatten', 'Flatten Values'], ['euler-filter', 'Euler Filter']] as const
const tangentPresets = [['auto', 'Auto'], ['smooth', 'Smooth'], ['linear', 'Linear'], ['step', 'Step'],
  ['slow', 'Slow'], ['fast', 'Fast'], ['tcb', 'TCB']] as const
type Tool = typeof timeTools[number][0] | CurveKeyTool | 'tangents' | 'simplify'
type NumberField = { label: string; resetValue: number; step: number; min?: number; max?: number }
const fieldClass = 'rounded border border-slate-600 bg-slate-950 px-2 py-1 text-slate-100 focus-visible:outline focus-visible:outline-sky-400'
const offset = { label: 'Offset (ms)', resetValue: 100, step: 1 }
const scale = { label: 'Scale factor', resetValue: 1, step: .01 }
const amountFields: Partial<Record<Tool, NumberField>> = {
  slide: offset,
  'soft-select': offset,
  'scale-keys': scale,
  'scale-value': scale,
  simplify: { label: 'Maximum value error', resetValue: .01, step: .01, min: Number.MIN_VALUE },
}
const radiusField = { label: 'Range (ms)', resetValue: 200, step: 1, min: Number.MIN_VALUE }
const falloffField = { label: 'Falloff', resetValue: 2, step: .1, min: Number.MIN_VALUE }

/** Preview and commit key edits through the native time and curve commands.
 * Selected targets are resolved from the current source on each preview. */
export function CurveKeyTools({ editor, options, targets, keys, timelineId, playheadMs, onClose, initialTool = 'align' }: {
  editor: EditorStateReturn
  options: KeyframeBatchOptions
  targets: readonly string[]
  keys: ReadonlySet<string>
  timelineId: string
  playheadMs: number
  onClose(): void
  initialTool?: Tool
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useNativeModal(dialog, 'select')
  const transaction = useCurveCommandPreview(editor)
  const [tool, setTool] = useState<Tool>(initialTool)
  const [amount, setAmount] = useState(() => amountFields[initialTool]?.resetValue ?? 1)
  const [radius, setRadius] = useState(radiusField.resetValue)
  const [falloff, setFalloff] = useState(falloffField.resetValue)
  const [tangent, setTangent] = useState<CurveTangentOptions>({
    preset: 'auto', side: 'both', clampOvershoot: true, tension: 0, continuity: 0, bias: 0,
  })
  const [message, setMessage] = useState('')
  const [ready, setReady] = useState(false)
  const [report, setReport] = useState('')
  const discard = () => { transaction.cancel(); setReady(false); setMessage(''); setReport('') }
  const mutate = (update: () => void) => { discard(); update() }
  const preview = () => {
    discard()
    try {
      const source = editor.getCommittedScene(), timeline = source.timelines.find(item => item.id === timelineId)
      if (!timeline) throw new Error('Choose an active timeline.')
      const scoped = new Set(targets)
      const tracks = timeline.tracks.filter(track => scoped.has(track.target) && track.keyframes.some(key => keys.has(key.id)))
      let command: EditorCommand | undefined, summary = ''
      if (tool === 'align' || tool === 'slide' || tool === 'scale-keys' || tool === 'soft-select') {
        const edit = tool === 'soft-select'
          ? { kind: 'move' as const, keys, amount, pivotMs: playheadMs, softMove: { radiusMs: radius, falloff } }
          : { kind: tool, keys, amount, pivotMs: playheadMs }
        command = prepareDopeSheetEdit(source, timelineId, tracks.map(track => track.target), edit, options)?.command
      } else if (tool === 'simplify') {
        let removed = 0, maxError = 0, worstTime = 0
        const commands: EditorCommand[] = []
        for (const track of tracks) {
          const result = simplifyCurveKeys(track, keys, amount)
          if (result.removed) commands.push(makeReplaceCurveKeysCmd(timelineId, track, result.track, options.context))
          removed += result.removed
          if (result.maxError > maxError) { maxError = result.maxError; worstTime = result.worstTimeMs }
        }
        if (commands.length) {
          command = makeBatchCmd('Simplify Curve Keys', commands)
          summary = `${removed} keys removed · Maximum error ${maxError.toPrecision(3)} at ${worstTime.toFixed(2)} ms.`
        }
      } else {
        const result = tool === 'tangents' ? curveTangentChanges(tracks, keys, tangent)
          : { changes: curveKeyChanges(tracks, keys, tool, amount), flatSegments: 0 }
        if (result.changes.length) command = makeCurveKeyframeChangesCmd(source, timelineId, result.changes, options)
        summary = result.flatSegments ? `${result.flatSegments} flat segments retained.` : ''
      }
      if (!command) throw new Error(summary || 'The selected keys are already at the requested setting or do not support this edit.')
      transaction.show(command)
      setReady(true); setReport(summary || 'Preview active in the curve and viewport.')
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : String(failure)) }
  }
  const apply = () => {
    try { transaction.commit(); onClose() }
    catch (failure) { discard(); setMessage(failure instanceof Error ? failure.message : String(failure)) }
  }
  const amountField = amountFields[tool]
  /** Commit a transient tool setting and discard any preview built from the preceding value. */
  const numberField = ({ label, ...constraints }: NumberField,
    value: number, update: (next: number) => void, key = label) =>
    <div key={key} className="flex min-w-0 flex-col gap-1">
      <span>{label}</span>
      <ScrubInput fieldLabel={label} value={value} {...constraints} resetOnContextMenu
        onChange={next => mutate(() => update(next))} />
    </div>
  return <dialog ref={dialog} aria-labelledby="curve-key-tools-title" className="w-[420px] max-w-[90vw] rounded border border-slate-600 bg-slate-900 p-4 text-xs text-slate-100 shadow-xl backdrop:bg-black/25"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <h2 id="curve-key-tools-title" className="mb-3 text-sm font-semibold">Curve Key Tools</h2>
    <label className="mb-3 flex flex-col gap-1">Operation
      <select className={fieldClass} value={tool} onChange={event => mutate(() => {
        const selected = event.target.value as Tool
        setTool(selected)
        setAmount(amountFields[selected]?.resetValue ?? 1)
      })}>
        <optgroup label="Timing">{timeTools.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</optgroup>
        <optgroup label="Values">{valueTools.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</optgroup>
        <option value="tangents">Set Tangents</option>
        <option value="simplify">Simplify Linear Keys</option>
      </select>
    </label>
    {amountField && numberField(amountField, amount, setAmount, tool)}
    {tool === 'soft-select' && <div className="mt-2 grid grid-cols-2 gap-2">
      {numberField(radiusField, radius, setRadius)}
      {numberField(falloffField, falloff, setFalloff)}
    </div>}
    {tool === 'tangents' && <div className="grid grid-cols-2 gap-2">
      <label className="flex flex-col gap-1">Preset
        <select className={fieldClass} value={tangent.preset} onChange={event => mutate(() => setTangent({ ...tangent, preset: event.target.value as CurveTangentPreset }))}>
          {tangentPresets.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1">Side
        <select className={fieldClass} value={tangent.side} onChange={event => mutate(() => setTangent({ ...tangent, side: event.target.value as CurveTangentSide }))}>
          <option value="both">In and Out</option><option value="in">In</option><option value="out">Out</option>
        </select>
      </label>
      <label className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={tangent.clampOvershoot}
        onChange={event => mutate(() => setTangent({ ...tangent, clampOvershoot: event.target.checked }))} /> Prevent overshoot</label>
      {tangent.preset === 'tcb' && (['tension', 'continuity', 'bias'] as const).map(key => numberField(
        { label: key[0].toUpperCase() + key.slice(1), resetValue: 0, step: .01, min: -1, max: 1 },
        tangent[key], value => setTangent({ ...tangent, [key]: value })))}
    </div>}
    {report && <p role="status" className="mt-3">{report}</p>}
    {message && <p role="alert" className="mt-3 text-red-300">{message}</p>}
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" className={fieldClass} onClick={onClose}>Cancel</button>
      <button type="button" className={fieldClass} onClick={preview}>Preview</button>
      <button type="button" className="rounded bg-blue-700 px-2 py-1 focus-visible:outline disabled:opacity-40" disabled={!ready} onClick={apply}>Apply</button>
    </div>
  </dialog>
}
