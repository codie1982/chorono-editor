'use client'
import ScrubInput from '@/components/inputs/ScrubInput'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
// ── CloneModal (BL-59) ────────────────────────────────────────────────────────
//
// "Clone with settings…" dialog. Quick Clone (Cmd+D) is fired straight
// from the context menu; this modal opens when the user wants to choose
// count + offset + animation toggle in a single dispatch.

import { useState } from 'react'
import { WorkbenchWindow } from '@/components/dock/WorkbenchWindow'
import type { Layer } from '@/lib/types'
import type { CloneMode } from '@/lib/clone/CloneTypes'

interface Props {
  source:                Layer
  sourceCount?:          number
  /** Whether any timeline has tracks targeting the source forest. Used
   *  to enable / disable the "duplicate animation" checkbox. */
  hasAnimationOnSource:  boolean
  onApply:               (params: CloneApplyParams) => boolean | void
  onClose:               () => void
}

export interface CloneApplyParams {
  count: number
  offsetX: number
  offsetY: number
  duplicateAnimation: boolean
  mode: CloneMode
}

const DEFAULT_OFFSET = 20
const MIN_COUNT  = 1
const MAX_COUNT  = 200
const MIN_OFFSET = -2000
const MAX_OFFSET = 2000

/** Numeric alternative to copy dragging. A failed/stale source command keeps
 * the window open. Form state is scoped to this invocation; workbench chrome
 * owns window placement throughout the operation.
 * Counts are occurrences of the forest, not a misleading single-layer total. */
export default function CloneModal({
  source, sourceCount = 1, hasAnimationOnSource, onApply, onClose,
}: Props) {
  const [count,   setCount]   = useState(1)
  const [offsetX, setOffsetX] = useState(DEFAULT_OFFSET)
  const [offsetY, setOffsetY] = useState(DEFAULT_OFFSET)
  const [dupAnim, setDupAnim] = useState(true)
  const [mode,    setMode]    = useState<CloneMode>('copy')
  const validCount = Number.isInteger(count) && count >= MIN_COUNT && count <= MAX_COUNT
  const canApply   = validCount && Number.isFinite(offsetX) && Number.isFinite(offsetY)

  /** Submit finite form values. Only successful dispatch closes the dialog. */
  function apply() {
    if (!canApply) return
    const applied = onApply({
      count,
      offsetX,
      offsetY,
      duplicateAnimation: dupAnim,
      mode,
    })
    if (applied !== false) onClose()
  }

  const title = sourceCount > 1 ? `Clone ${sourceCount} selected sources` : `Clone “${source.name}”`
  return (
    <WorkbenchWindow id="clone" label="Clone selection" title={title} icon="⧉" center onClose={onClose}
      help={<DocumentationHelp topic="editor/layers/cloning" />}>
        {/* Clone Mode — Copy + Instance enabled (Reference/Virtual Phase 3) */}
        <div className="mb-3">
          <label className="block text-[10px] uppercase tracking-wider text-gray-500 mb-1">
            Mode
          </label>
          <div className="grid grid-cols-2 gap-1">
            <ModePill label="Independent Copy"
              active={mode === 'copy'}
              disabled={false}
              onClick={() => setMode('copy')}
            />
            <ModePill label="Linked Instance"
              active={mode === 'instance'}
              disabled={false}
              onClick={() => setMode('instance')}
            />
          </div>
          <div className="mt-1 text-[10px] text-gray-600 italic">
            {mode === 'copy' && 'Independent deep copy. Editing source has no effect.'}
            {mode === 'instance' && 'Linked appearance; transforms and copied animation remain independent. Group child membership is a snapshot.'}
          </div>
        </div>

        {/* Count */}
        <div className="mb-3">
          <label className="block text-[10px] uppercase tracking-wider text-gray-500 mb-1">
            Number of clones
          </label>
          <div className="flex items-center gap-2">
            <input type="range" aria-label="Clone count slider" className="min-w-0 flex-1 accent-blue-500"
              min={MIN_COUNT} max={Math.min(50, MAX_COUNT)} value={Math.min(count, 50)}
              onChange={event => setCount(Number(event.target.value))} />
            <div className="w-24 shrink-0"><ScrubInput fieldLabel="Number of clones"
              min={MIN_COUNT} max={MAX_COUNT} resetValue={MIN_COUNT} value={count} onChange={setCount} /></div>
          </div>
          {!validCount && (
            <div className="mt-1 text-[10px] text-rose-400">
              Count must be between {MIN_COUNT} and {MAX_COUNT}.
            </div>
          )}
        </div>

        {/* Offset */}
        <div className="mb-3 grid grid-cols-2 gap-2">
          <NumberField
            label="Offset X (px)"
            value={offsetX}
            onChange={setOffsetX}
            min={MIN_OFFSET}
            max={MAX_OFFSET}
          />
          <NumberField
            label="Offset Y (px)"
            value={offsetY}
            onChange={setOffsetY}
            min={MIN_OFFSET}
            max={MAX_OFFSET}
          />
        </div>
        <div className="-mt-1 mb-3 text-[10px] text-gray-600">
          Parent-local offset per occurrence; descendants retain their local layout.
        </div>

        {/* Animation duplication */}
        <div className="mb-4">
          <label className="flex items-center gap-2 text-[11px] text-gray-300">
            <input
              type="checkbox"
              checked={dupAnim}
              disabled={!hasAnimationOnSource}
              onChange={(e) => setDupAnim(e.target.checked)}
              className="accent-blue-500"
            />
            <span className={hasAnimationOnSource ? '' : 'text-gray-600'}>
              Duplicate animation tracks from all timelines
              {!hasAnimationOnSource && (
                <span className="ml-1 text-gray-600 italic">(no tracks on source)</span>
              )}
            </span>
          </label>
        </div>

        {/* Summary */}
        <div className="mb-4 px-3 py-2 bg-gray-800/50 border border-gray-800 rounded text-[11px] text-gray-400">
          Will create <span className="text-gray-200 font-medium">{count}</span> new occurrence
          {count === 1 ? '' : 's'} of the selected forest, including descendants
          {dupAnim && hasAnimationOnSource && ' + duplicate animation'}.
          Layer count includes every descendant; overlapping parent/child selections clone once. One undo step.
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="text-[11px] px-3 py-1 rounded text-gray-300 hover:bg-gray-800"
          >
            Cancel
          </button>
          <button
            onClick={apply}
            disabled={!canApply}
            className="text-[11px] px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Clone
          </button>
        </div>
    </WorkbenchWindow>
  )
}

// ── Subcomponents ───────────────────────────────────────────────────────────

function ModePill({
  label, active, disabled, onClick,
}: {
  label: string
  active: boolean
  disabled: boolean
  onClick?: () => void
}) {
  return (
    <button
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={
        'text-[10px] px-2 py-1 rounded border transition-colors ' +
        (active
          ? 'bg-blue-600 border-blue-500 text-white'
          : disabled
            ? 'bg-gray-900 border-gray-800 text-gray-600 cursor-not-allowed'
            : 'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-500')
      }
    >
      {label}
    </button>
  )
}

function NumberField({
  label, value, onChange, min, max, step = 1,
}: {
  label: string
  value: number
  onChange: (n: number) => void
  min?: number
  max?: number
  step?: number
}) {
  return (
    <div>
      <label className="block text-[10px] uppercase tracking-wider text-gray-500 mb-1">
        {label}
      </label>
      <ScrubInput fieldLabel={label} value={value} onChange={onChange}
        min={min} max={max} step={step} resetValue={DEFAULT_OFFSET} />
    </div>
  )
}
