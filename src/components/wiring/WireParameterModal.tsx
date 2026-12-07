'use client'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
// ── WireParameterModal (BL-05) ────────────────────────────────────────────────
// Modal for creating + editing ParameterWires. Two side-by-side picker
// columns + an expression editor + a live preview row.
//
// Modes:
//   - "edit"  → existingWire supplied; fields prefilled; "Delete Wire" visible
//   - "new"   → preFilledTarget (optional) — PropertiesPanel 🔗 click sets this
//
// Apply commits via makeAddParameterWireCmd / makeUpdateParameterWireCmd so
// undo/redo works.

import { useRef, useId, useState, useMemo } from 'react'
import type { ChronoScene, ParameterRef, ParameterWire } from '@/lib/types'
import { newParameterWire } from '@/lib/defaults'
import {
  makeAddParameterWireCmd, makeUpdateParameterWireCmd, makeDeleteParameterWireCmd,
} from '@/lib/editor/commands-interactive'
import type { OverrideMap } from '@/lib/evaluator'
import type { ParamValueMap } from '@/lib/runtime/paramResolver'
import { inspectWire } from '@/lib/wiring/WirePreview'
import { paramRefKey } from '@/lib/wiring/helpers'
import { wireLayerTargets } from '@/lib/wiring/WireAdmission'
import type { ExpressionValue } from '@/lib/core/expression/ExpressionValue'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import SourceParameterPicker from './SourceParameterPicker'
import MappingPresets from './MappingPresets'

interface Props {
  scene: ChronoScene
  sourceOverrides?: OverrideMap
  paramValues?: ParamValueMap
  timeMs?: number
  editor: EditorStateReturn
  /** When supplied, modal opens in EDIT mode and prefills from this wire. */
  existingWire?: ParameterWire | null
  /** Optional target prefilled when modal opens in NEW mode (PropertiesPanel
   *  click sets this). */
  preFilledTarget?: ParameterRef | null
  onClose: () => void
}

/** Review one Wire against the shared pre-wire runtime frame. Draft state is
 * owned until close; revision changes invalidate Apply rather than replacing
 * manual edits. Only a finite, cycle-free candidate becomes one editor command.
 * Without a frame, the shared explicit static/default source fallback applies. */
export default function WireParameterModal({
  scene, editor, existingWire, preFilledTarget, onClose, sourceOverrides, paramValues, timeMs,
}: Props) {
  const isEdit = !!existingWire
  const [initialWire] = useState(() => existingWire ?? newParameterWire(preFilledTarget ? { target: preFilledTarget } : undefined))
  const revision = useRef(editor.getRevision())
  const expressionId = useId()
  const stale = revision.current !== editor.getRevision()

  const [source,     setSource]     = useState<ParameterRef | null>(initialWire.source.propertyPath ? initialWire.source : null)
  const [target,     setTarget]     = useState<ParameterRef | null>(initialWire.target.propertyPath ? initialWire.target : null)
  const [expression, setExpression] = useState(initialWire.expression)
  const [enabled,    setEnabled]    = useState(initialWire.enabled)
  const [clampOn,    setClampOn]    = useState(initialWire.clamp?.enabled ?? false)
  const [clampMin,   setClampMin]   = useState<string>(initialWire.clamp?.min != null ? String(initialWire.clamp.min) : '')
  const [clampMax,   setClampMax]   = useState<string>(initialWire.clamp?.max != null ? String(initialWire.clamp.max) : '')

  const [applyError, setApplyError] = useState<string | null>(null)
  const scalarTarget = !target || target.valueType === 'number' || target.valueType === 'boolean'
  const candidate: ParameterWire = { ...initialWire, source: source ?? initialWire.source,
    target: target ?? initialWire.target, expression, enabled,
    clamp: clampOn || initialWire.clamp ? { ...initialWire.clamp, enabled: clampOn && scalarTarget, min: clampMin.trim() ? Number(clampMin) : undefined, max: clampMax.trim() ? Number(clampMax) : undefined } : undefined }
  const { error: exprError, source: sourcePreview, value: result } = useMemo(() => source && target
    ? inspectWire(candidate, scene, sourceOverrides, paramValues, timeMs) : { error: null, source: null, value: null },
  [source, target, expression, enabled, clampOn, clampMin, clampMax, scalarTarget, scene, sourceOverrides, paramValues, timeMs])

  const canApply =
    source != null && target != null
    && paramRefKey(source) !== paramRefKey(target)
    && expression.trim().length > 0
    && exprError == null && result !== null && !stale

  /** Publish one command. The host can still refuse spatial edits in Flat
   * view, even when the candidate's source, target and formula are valid. */
  function applyAndClose() {
    if (!canApply || !source || !target || editor.getRevision() !== revision.current) return
    setApplyError(null)
    const checked = inspectWire(candidate, editor.getScene(), sourceOverrides, paramValues, timeMs)
    if (checked.error || checked.value === null) { setApplyError(checked.error); return }
    try {
      if (existingWire) {
        const next = { ...candidate, updatedAt: Date.now() }
        editor.dispatchCommand(makeUpdateParameterWireCmd(existingWire.id, existingWire, next))
      } else {
        editor.dispatchCommand(makeAddParameterWireCmd(newParameterWire({
          source, target, expression, enabled, clamp: candidate.clamp,
        })))
      }
    } catch (error) {
      setApplyError(error instanceof Error ? error.message : String(error))
      return
    }
    onClose()
  }

  function deleteAndClose() {
    if (!existingWire) return
    if (!window.confirm('Delete this wire? This can be undone with ⌘Z.')) return
    editor.dispatchCommand(makeDeleteParameterWireCmd(existingWire))
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Wire Parameter" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } }}
        className="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl w-[820px] max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-700 shrink-0">
          <h2 className="text-sm font-semibold text-gray-100">
            {isEdit ? '🔗 Edit Wire' : '🔗 Wire Parameter'}
          </h2>
          <DocumentationHelp topic="editor/state-machines/wires" className="ml-auto mr-1" />
          <button onClick={onClose} className="text-gray-500 hover:text-gray-300 text-lg leading-none">×</button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {/* Source + target side-by-side */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-amber-400 mb-1.5">Source</div>
              <SourceParameterPicker
                scene={scene}
                value={source}
                onChange={ref => { setSource(ref); setApplyError(null) }}
                excludeRef={target}
                accentClass="text-amber-300"
              />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-emerald-400 mb-1.5">Target</div>
              <SourceParameterPicker
                scene={scene}
                value={target}
                onChange={ref => { setTarget(ref); setApplyError(null) }}
                excludeRef={source}
                layerRefs={wireLayerTargets}
                includeSceneParameters={false}
                accentClass="text-emerald-300"
              />
            </div>
          </div>

          {applyError && <p role="alert" className="text-xs text-red-400">{applyError}</p>}
          {stale && <p role="alert" className="text-xs text-amber-300">Scene changed while this dialog was open. Reopen it to preserve the current source.</p>}
          {/* Expression */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] uppercase tracking-wider text-sky-400">Expression</span>
              {scalarTarget && (!source || ['number', 'boolean', 'string'].includes(source.valueType)) && <MappingPresets expression={expression} onChange={setExpression} />}
            </div>
            <input
              aria-label="Wire expression" aria-invalid={!!exprError} aria-describedby={`${expressionId}-error`}
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (canApply) applyAndClose() }
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
              }}
              placeholder="e.g. map(source, 0, 1, 0, 360)"
              spellCheck={false}
              className={`w-full bg-gray-950 border rounded px-2 py-1.5 text-[12px] font-mono outline-none focus:border-gray-500 ${
                exprError ? 'border-red-500 text-red-300' : 'border-gray-700 text-gray-100'
              }`}
            />
            {exprError && (
              <div id={`${expressionId}-error`} role="alert" className="text-[10px] text-red-400 px-1 mt-1">{exprError}</div>
            )}
          </div>

          {/* Preview */}
          <div className="bg-gray-950 border border-gray-800 rounded px-2 py-1.5 text-[11px] font-mono flex items-center gap-3">
            <span className="text-gray-500">preview:</span>
            {source == null ? (
              <span className="text-gray-600 italic">pick a source to preview</span>
            ) : sourcePreview == null ? (
              <span className="text-gray-600 italic">source has no current value</span>
            ) : (
              <>
                <span className="text-gray-500">source =</span>
                <span className="text-amber-300">{formatValue(sourcePreview)}</span>
                <span className="text-gray-600">→</span>
                <span className="text-emerald-300">{result == null ? '—' : formatValue(result)}</span>
              </>
            )}
          </div>

          {/* Options */}
          <div className="flex items-center gap-4 text-[11px] text-gray-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Enabled
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" disabled={!scalarTarget} checked={clampOn && scalarTarget} onChange={(e) => setClampOn(e.target.checked)} />
              Clamp output
            </label>
            {clampOn && scalarTarget && (
              <>
                <span className="text-gray-500 text-[10px]">min</span>
                <CalculationNumberInput aria-label="clamp Min" value={clampMin}
                  onChange={(e) => setClampMin(e.target.value)}
                  className="w-16 bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-[11px] text-gray-100 font-mono outline-none" onCalculate={calculated => setClampMin(String(calculated))} />
                <span className="text-gray-500 text-[10px]">max</span>
                <CalculationNumberInput aria-label="clamp Max" value={clampMax}
                  onChange={(e) => setClampMax(e.target.value)}
                  className="w-16 bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-[11px] text-gray-100 font-mono outline-none" onCalculate={calculated => setClampMax(String(calculated))} />
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-gray-700 shrink-0">
          <div>
            {isEdit && (
              <button
                onClick={deleteAndClose}
                className="px-3 py-1 text-[11px] rounded bg-red-900/40 hover:bg-red-800/60 text-red-300 border border-red-800/40"
              >
                Delete Wire
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1 text-[11px] rounded bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700"
            >
              Cancel
            </button>
            <button
              onClick={applyAndClose}
              disabled={!canApply}
              className="px-3 py-1 text-[11px] rounded bg-sky-700 hover:bg-sky-600 text-white border border-sky-500 disabled:opacity-40 disabled:cursor-not-allowed"
              title={!canApply ? 'Pick source + target + a valid expression' : 'Apply'}
            >
              {isEdit ? 'Apply Changes' : 'Create Wire'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Preview helper — resolve a source value at modal-open time (static fallback,
// no live override map; preview only shows magnitude).
function formatValue(n: ExpressionValue): string {
  if (typeof n !== 'number') return typeof n === 'object' ? JSON.stringify(n) : String(n)
  if (Math.abs(n) >= 1000) return n.toFixed(0)
  if (Math.abs(n) >= 1)    return n.toFixed(2)
  return n.toFixed(4)
}

