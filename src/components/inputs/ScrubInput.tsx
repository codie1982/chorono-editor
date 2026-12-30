'use client'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { NumericStepButtons } from './NumericStepButtons'
import { NumericRangePopover } from './NumericRangePopover'
import { formulaControlBlocked, keyedPropertyProps, useNumericPropertyInput } from './expressions/NumericPropertyContext'
import { CalculationButton } from './expressions/CalculationButton'
import { PropertyFormulaEditor } from './expressions/PropertyFormulaEditor'
import { inspectNumericLiteral, numericInputExpression } from '@/lib/editor/inputExpressions/NumericInputExpression'
import { modifierParameterAddress } from '@/lib/modifiers/parameterAnimation'
import { propertyExpressionConstraints } from '@/lib/expression/properties/PropertyExpressionCapability'

interface Props {
  /** Associates the native input with an external settings label. */
  id?: string
  value:     number
  onChange:  (v: number) => void
  /** Called when a typed draft parses within bounds even if it equals the
   * controlled value and therefore does not dispatch `onChange`. */
  onValidDraft?: () => void
  /** Restore controlled text after a source owner rejects an update. */
  resetRevision?: number
  /** Abandon the draft when the owning source snapshot is superseded. */
  sourceRevision?: object
  /** Display a blank Mixed literal. Value anchors scrubs, steps and calculations. */
  mixed?: boolean
  min?:      number
  max?:      number
  step?:     number
  /**
   * How many UNITS the value moves per ONE CSS pixel of horizontal mouse
   * movement. Default = step (so dragging 1px == one step). Larger values
   * make the scrubber faster.
   */
  sensitivity?: number
  /** Extra classes for the input element. */
  className?: string
  placeholder?: string
  /** Disable the scrub-drag behaviour but keep keyboard editing. */
  disableScrub?: boolean
  /** Keep a local number draft during a drag and commit it once on release. */
  commitScrubOnRelease?: boolean
  disabled?: boolean
  title?: string
  /** Explicit owning numeric source path; schema scopes may supply it instead. */
  propertyPath?: string
  fieldLabel?: string
  /** Authored default for right-click reset, in the field's own units. */
  resetValue?: number
  /** Prefer reset to the range popover for a bounded field in a native dialog. */
  resetOnContextMenu?: boolean
  /** Counts and other discrete fields accept complete signed integers. */
  integer?: boolean
  /** Clamp typed values on commit when the field uses interactive saturation. */
  clampInput?: boolean
}

const decimalDraft = /^[+-]?(?:(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d*)?|[.,]?)$/i
const integerDraft = /^[+-]?\d*$/

/** Apply an editor interaction's inclusive bounds in display units. */
function bounded(value: number, min = -Infinity, max = Infinity): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Number input with horizontal scrub-drag behaviour (Blender / After Effects
 * style):
 *   - Press inside the input + drag right → value increases
 *   - Drag left → value decreases
 *   - A progress bar overlays the input showing the value within [min, max]
 *   - Bar persists 3s after release, then fades out
 *
 * Typed text is a local draft committed once on blur/Enter; untouched blur and
 * Escape never dispatch a value. An external controlled-value change discards
 * that draft, preserving the component's existing external-update policy.
 * Registered numeric fields expose fx/double-click for a saved constant formula;
 * a saved recipe makes the literal read-only until explicit Convert to value.
 * A mixed selection instead displays a blank literal and accepts an explicit
 * number even if it equals the numeric fallback used for scrubbing.
 * Invalid characters are rejected at entry. Literal bounds are validated on
 * commit, with opt-in saturation for count fields. Step buttons and range
 * gestures share the field limits. Right-click opens a finite-range slider or
 * resets to the authored default (zero when unspecified). Native dialogs may
 * opt into reset since a page-level popover cannot overlay the top layer.
 * Click-without-drag focuses the decimal text field as usual.
 *
 * Hold SHIFT while dragging for 10× sensitivity; ALT for 0.1× (fine adjust).
 */
export default function ScrubInput({
  id,value, onChange, onValidDraft, resetRevision, sourceRevision, mixed = false, min, max, step = 1,
  sensitivity, className = '',
  placeholder, disableScrub, commitScrubOnRelease, disabled, title, propertyPath, fieldLabel, resetValue: authoredReset, resetOnContextMenu, integer: wholeNumber, clampInput,
}: Props) {
  const candidate = useNumericPropertyInput(propertyPath, fieldLabel)
  const keyProps = keyedPropertyProps(mixed ? null : candidate)
  let property = candidate
  let rule
  try { if (candidate?.layer) rule = propertyExpressionConstraints(candidate.layer, candidate.path, 'number', 'constant') } catch { property = null }
  const integer = wholeNumber ?? rule?.integer
  const resetValue = authoredReset ?? (typeof rule?.defaultValue === 'number' ? rule.defaultValue : undefined)
  const [focused, setFocused] = useState(false)
  const [arrowDraft, setArrowDraft] = useState<number>()
  const owner = property?.layer
  const saved = owner && property ? numericInputExpression(owner, property.path) : undefined
  const live = owner && property ? owner.propertyExpressions?.fields[property.path] : undefined
  const frameKey = property ? 'layers.' + property.layerId + '.' + property.path : ''
  const evaluated = live && property?.frame?.overrides.get(frameKey)
  const shownValue = typeof evaluated === 'number' ? evaluated : value
  const liveError = live && (property?.frame?.expressionErrors?.get(frameKey) ?? property?.frame?.expressionErrors?.get('scene'))
  const propertyKey = property ? JSON.stringify([property.layerId, property.path]) : ''
  const [formulaEditor, setFormulaEditor] = useState<{ target: string; formula?: string } | null>(null)
  // A selection/path change closes the old draft instead of retargeting it.
  useEffect(() => { setFormulaEditor(null) }, [propertyKey])
  const [error, setError] = useState('')
  const [rangeAnchor, setRangeAnchor] = useState<HTMLInputElement>()
  const canEdit = !disabled && !saved && !live
  const hasRange = min !== undefined && max !== undefined && Number.isFinite(min) && Number.isFinite(max) && min < max
  const opensRange = hasRange && !resetOnContextMenu
  const inputLabel = property?.label ?? fieldLabel ?? placeholder ?? 'value'
  const standaloneCalculator = !candidate || !!modifierParameterAddress(candidate.path)
  const hasFormulaControl = !!property || standaloneCalculator
  const formulaDisabled = !!property && formulaControlBlocked(property, 'number', disabled)
  useEffect(() => { if (formulaDisabled) setFormulaEditor(null) }, [formulaDisabled])
  const increment = Number.isFinite(step) && step > 0 ? step : 1
  useEffect(() => { setRangeAnchor(undefined) }, [canEdit, opensRange, propertyKey, sourceRevision])
  // Internal text state lets the user type "3.5" without React clobbering it
  // mid-edit. We commit on blur / Enter.
  const literal = mixed ? '' : String(shownValue)
  const [text, setText] = useState(literal)
  const dirtyRef = useRef(false)
  const latest = useRef({ value: shownValue, literal, mixed, onChange, propertyKey, resetRevision, sourceRevision })
  // Invalidate a typed draft before effects as well: blur can arrive between
  // an external value's render and its passive text-sync effect.
  if (!Object.is(latest.current.value, shownValue) || latest.current.mixed !== mixed
    || latest.current.propertyKey !== propertyKey || latest.current.resetRevision !== resetRevision
    || latest.current.sourceRevision !== sourceRevision) dirtyRef.current = false
  latest.current = { value: shownValue, literal, mixed, onChange, propertyKey, resetRevision, sourceRevision }
  useEffect(() => { dirtyRef.current = false; setText(literal); setError('') }, [literal, shownValue, propertyKey, resetRevision, sourceRevision])

  /** Open only this source field, carrying any uncommitted/invalid typed draft.
   * Clear blur ownership before native modal focus moves away from the input. */
  const openFormula = () => {
    if (!property || formulaControlBlocked(property, 'number', disabled)) return
    setFormulaEditor({ target: propertyKey, formula: dirtyRef.current || error ? text : undefined })
    dirtyRef.current = false; setText(literal); setError('')
  }

  /** Commit only a changed, finite typed draft. Clear ownership before invoking
   * the controlled callback, so Enter + blur or synchronous rerenders cannot
   * dispatch the same edit twice or overwrite a later viewport/source update. */
  const handleBlur = () => {
    if (!dirtyRef.current) return
    dirtyRef.current = false
    if (mixed && !text) return
    const result = inspectNumericLiteral(text.replace(',', '.'), clampInput ? {} : { min, max })
    if (result.value === null) {
      setError(result.error ?? '')
      return
    }
    commitValue(result.value)
  }

  /** Publish a changed display-unit value once, or just resync the draft. */
  const commitValue = (next: number) => {
    if (!canEdit || !Number.isFinite(next)) return
    if (integer && !Number.isInteger(next)) {
      setError('Enter a whole number.')
      return
    }
    const value = bounded(next, min, max), current = latest.current
    dirtyRef.current = false
    setError('')
    setText(String(value))
    onValidDraft?.()
    if (current.mixed || value !== current.value) current.onChange(value)
  }

  /** Step from a usable typed draft, with the controlled value as fallback. */
  const stepValue = (direction: 1 | -1) => {
    const draft = dirtyRef.current ? inspectNumericLiteral(text.replace(',', '.')).value : null
    const base = draft ?? latest.current.value
    commitValue(Number((base + direction * increment).toPrecision(15)))
  }

  /** Open the field's slider or restore its authored default. */
  const activateSecondaryControl = (anchor: HTMLInputElement) => {
    if (opensRange) {
      dirtyRef.current = false
      setText(latest.current.literal)
      setError('')
      setRangeAnchor(anchor)
    } else {
      if (Number.isFinite(resetValue)) commitValue(resetValue!)
    }
  }

  const secondaryHint = opensRange ? ' · Right-click to open slider' : resetValue !== undefined ? ' · Right-click to reset' : ''
  const hint = 'Drag horizontally to scrub · Shift = 10× · Alt = 0.1×' + (canEdit ? secondaryHint : '')

  // Scrubber state
  const [scrubbing, setScrubbing] = useState(false)
  const [barVisible, setBarVisible] = useState(false)
  const dragRef = useRef<{ pointerId: number; startX: number; startVal: number; draft?: number } | null>(null)
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const movedRef = useRef(false)   // distinguish click-to-focus from drag

  // ── Drag math ──────────────────────────────────────────────────────────
  const handlePointerDown = (e: React.PointerEvent<HTMLInputElement>) => {
    if (disableScrub || !canEdit || e.button !== 0) return
    // If the input already has focus, don't start a scrub — let user edit text.
    if (e.currentTarget.ownerDocument.activeElement === e.currentTarget) return

    dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startVal: Number(value) || 0 }
    movedRef.current = false
    // Capture pointer so we get move/up even if user drags off the input.
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLInputElement>) => {
    if (dragRef.current?.pointerId !== e.pointerId) return
    const dx = e.clientX - dragRef.current.startX
    // Only count as a drag after 2px movement (lets a tiny shake count as click)
    if (Math.abs(dx) < 2 && !movedRef.current) return
    movedRef.current = true
    if (!scrubbing) {
      setScrubbing(true)
      setBarVisible(true)
      // Cancel any pending fade-out from a previous scrub
      if (fadeTimerRef.current) {
        clearTimeout(fadeTimerRef.current)
        fadeTimerRef.current = null
      }
    }

    // Sensitivity: default = step. Shift = 10×, Alt = 0.1×.
    let perPx = sensitivity ?? step
    if (e.shiftKey)  perPx *= 10
    if (e.altKey)    perPx *= 0.1

    let next = dragRef.current.startVal + dx * perPx
    if (integer) next = Math.round(next)
    else if (step > 0 && !e.altKey) next = Math.round(next / step) * step
    next = bounded(next, min, max)
    if (commitScrubOnRelease) {
      dragRef.current.draft = next
      setText(String(next))
    } else if (latest.current.mixed || next !== latest.current.value) latest.current.onChange(next)
  }

  /** Release an owned drag once. Native cancellation can remove capture first. */
  const releaseDrag = (target: HTMLInputElement, pointerId: number) => {
    const drag = dragRef.current
    if (drag?.pointerId !== pointerId) return null
    dragRef.current = null
    if (target.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId)
    setScrubbing(false)
    return drag
  }

  /** End a live scrub or discard its visual feedback after cancellation. */
  const handlePointerUp = (e: React.PointerEvent<HTMLInputElement>) => {
    const drag = releaseDrag(e.currentTarget, e.pointerId)
    if (drag && movedRef.current) {
      if (commitScrubOnRelease) {
        if (drag.startVal === latest.current.value && drag.draft !== undefined) commitValue(drag.draft)
        else setText(latest.current.literal)
      }
      // Keep bar visible for 3s, then fade out
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current)
      fadeTimerRef.current = setTimeout(() => {
        setBarVisible(false)
        fadeTimerRef.current = null
      }, 3000)
      // Prevent the click-to-focus default so we don't open the keyboard cursor
      e.preventDefault()
    }
  }

  /** Clear drag state on Escape, pointer cancellation or lost capture. */
  const cancelDrag = (target: HTMLInputElement, pointerId: number) => {
    if (!releaseDrag(target, pointerId)) return
    setBarVisible(false)
    if (commitScrubOnRelease) setText(latest.current.literal)
  }

  // Cleanup pending timers on unmount
  useEffect(() => {
    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current)
    }
  }, [])

  // ── Progress bar fill ratio ────────────────────────────────────────────
  const lo = min ?? 0
  const hi = max ?? Math.max(100, Math.abs(Number(value)) * 2 || 100)
  const span = hi - lo
  const pct = span > 0
    ? Math.max(0, Math.min(1, ((dragRef.current?.draft ?? Number(value)) - lo) / span)) * 100
    : 50

  // ── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="relative min-w-0 w-full">
      <input
        data-scrub-input=""
        id={id}
        type="text"
        disabled={disabled}
        inputMode={integer ? 'numeric' : 'decimal'}
        aria-label={property?.label ?? fieldLabel}
        aria-description={mixed ? 'Mixed values' : undefined}
        aria-keyshortcuts={canEdit ? 'ArrowUp ArrowDown Shift+F10' : undefined}
        readOnly={!!saved || !!live}
        aria-invalid={!!error || !!liveError}
        onDoubleClick={event => {
          if (!property) return
          event.preventDefault(); event.stopPropagation()
          openFormula()
        }}
        value={arrowDraft !== undefined ? String(arrowDraft) : focused || dirtyRef.current || mixed || scrubbing || Math.abs(shownValue) < 0.0001
          ? text : String(Number(shownValue.toFixed(4)))}
        onFocus={() => setFocused(true)}
        placeholder={mixed ? 'Mixed' : placeholder}
        title={title ?? hint}
        onContextMenu={event => {
          if (!canEdit) return
          event.preventDefault()
          event.stopPropagation()
          activateSecondaryControl(event.currentTarget)
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={event => cancelDrag(event.currentTarget, event.pointerId)}
        onLostPointerCapture={event => cancelDrag(event.currentTarget, event.pointerId)}
        onChange={event => {
          const draft = event.currentTarget.value.trim()
          if (!(integer ? integerDraft : decimalDraft).test(draft)) {
            setError(integer ? 'Enter a whole number.' : 'Enter a complete finite number.')
            return
          }
          dirtyRef.current = true
          setText(draft)
          setError('')
        }}
        onBlur={() => { setFocused(false); handleBlur() }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.nativeEvent.isComposing) return
          if (canEdit && (e.key === 'ContextMenu' || e.shiftKey && e.key === 'F10')) {
            e.preventDefault(); e.stopPropagation()
            activateSecondaryControl(e.currentTarget)
          }
          if (canEdit && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !e.ctrlKey && !e.metaKey) {
            e.preventDefault(); e.stopPropagation()
            stepValue(e.key === 'ArrowUp' ? 1 : -1)
          }
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur() }
          if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation(); setError('')
            dirtyRef.current = false
            if (dragRef.current) cancelDrag(e.currentTarget, dragRef.current.pointerId)
            setText(latest.current.literal)
            e.currentTarget.blur()
          }
        }}
        className={`relative z-10 w-full bg-gray-800 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200
          focus:outline-none focus:border-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300
          ${scrubbing ? 'cursor-ew-resize select-none' : 'cursor-ew-resize'}
          ${hasFormulaControl ? (canEdit ? 'pr-12' : 'pr-8') : (canEdit ? 'pr-5' : '')}
          ${mixed ? 'placeholder:text-slate-300' : ''}
          ${saved || live ? 'text-violet-200' : ''} ${className}`}
        {...keyProps}
        style={{ ...keyProps.style, touchAction: 'none' }}
      />
      {property && <button type="button" aria-label={`Edit expression for ${property.label}`} aria-haspopup="dialog" disabled={formulaDisabled} title={live ? `Live formula: ${live.formula}` : saved ? `Saved formula: ${saved.formula}` : 'Edit a numeric formula'}
        onMouseDown={event => event.preventDefault()} onClick={event => { event.preventDefault(); event.stopPropagation(); openFormula() }}
        className={`absolute right-0 top-0 z-20 h-7 w-8 rounded-r text-xs focus-visible:outline focus-visible:outline-blue-400 disabled:opacity-40 ${saved || live ? 'text-violet-200 bg-violet-900/50' : 'text-gray-400 hover:bg-gray-700'}`}>fx</button>}
      {standaloneCalculator && <span className="absolute right-0 top-0 z-20"><CalculationButton label={fieldLabel ?? placeholder ?? 'value'} value={shownValue} kind="number" min={min} max={max} integer={integer} disabled={disabled} onResult={result => commitValue(result as number)} /></span>}
      {canEdit && <span className={`absolute top-px z-20 flex h-[26px] w-4 flex-col rounded border-l border-gray-600 ${hasFormulaControl ? 'right-8' : 'right-px'}`}>
        <NumericStepButtons key={propertyKey} label={inputLabel} value={shownValue} step={increment} min={min}
          pending={mixed || dirtyRef.current} max={max} reset={resetValue} integer={integer} revision={sourceRevision} preview={setArrowDraft}
          commit={commitValue} click={stepValue} />
      </span>}
      {rangeAnchor && canEdit && opensRange && <NumericRangePopover anchor={rangeAnchor} label={inputLabel}
        value={shownValue} min={min} max={max} step={step} onCommit={commitValue} onClose={() => setRangeAnchor(undefined)} />}
      {!live && saved && saved.value !== value && <p className="mt-1 text-[11px] text-amber-300">Source changed; formula was not reapplied.</p>}
      {liveError && <p role="alert" className="mt-1 text-[11px] text-amber-300">{liveError}</p>}
      {error && <p role="alert" className="mt-1 text-[11px] text-amber-300">{error}</p>}
      {formulaEditor && formulaEditor.target === propertyKey && property && !formulaDisabled && <PropertyFormulaEditor key={propertyKey} input={property} limits={{ min, max }} initialFormula={formulaEditor.formula} onClose={() => setFormulaEditor(null)} />}
      {/* Progress bar overlay — z-0 so it sits BEHIND the text */}
      {barVisible && (
        <div
          className={`absolute left-0 bottom-0 h-[3px] rounded-b transition-opacity duration-700 ${scrubbing ? 'opacity-90' : 'opacity-60'}`}
          style={{
            width: `${pct}%`,
            background: scrubbing
              ? 'linear-gradient(90deg, #3B82F6, #60A5FA)'
              : 'linear-gradient(90deg, #2563EB, #60A5FA)',
            pointerEvents: 'none',
          }}
        />
      )}
    </div>
  )
}
