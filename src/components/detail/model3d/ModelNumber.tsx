'use client'
import ScrubInput from '@/components/inputs/ScrubInput'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { useModelWireField } from './ModelWireFieldContext'
import { ModelKeyButton, useModelAnimationScrubCommit } from './ModelAnimationKeyContext'

/** The 3D inspectors share the 2D text-and-scrub numeric control. Drafts and
 * bounds are validated by ScrubInput before source or view-local callbacks run;
 * the compact row/column layout and visible unit suffix belong to the 3D
 * inspector. Older call sites encode a known measurement unit in the label;
 * preserve their accessible name and move only the visible unit. Values and
 * limits are already in the indicated display unit. */
export function ModelNumber({ label, value, onChange, step = .1, disabled = false, min, max, layout = 'row', keyPath, unit, integer, clampInput = min !== undefined || max !== undefined, commitScrubOnRelease, resetValue }: {
  label: string; value: number; onChange(value: number): void; step?: number; disabled?: boolean; min?: number; max?: number;
  layout?: 'row' | 'column'; keyPath?: string; unit?: string; integer?: boolean; clampInput?: boolean; commitScrubOnRelease?: boolean; resetValue?: number
}) {
  const display = Number(value.toFixed(Math.abs(value) < .001 ? 8 : 5))
  const embeddedUnit = unit ? null : label.match(/ \((m|cm|in|px|deg|degrees|°)\)$/)
  const displayUnit = unit ?? embeddedUnit?.[1]
  const visibleLabel = embeddedUnit ? label.slice(0, embeddedUnit.index) : label
  const commitAnimationScrub = useModelAnimationScrubCommit(keyPath)
  const wire = useModelWireField(keyPath)
  return <div className={`min-w-0 gap-2 text-xs ${layout === 'row' ? 'flex items-center justify-between' : 'flex flex-col'}`}>
    <span className="flex min-w-0 items-center gap-1" onContextMenu={wire && !wire.disabled && !disabled ? event => {
      event.preventDefault()
      event.stopPropagation()
      wire.open()
    } : undefined}>
      {visibleLabel}
      {wire && <button type="button" aria-label={`Wire Parameter for ${label}`} disabled={disabled || wire.disabled}
        title={wire.driven ? 'Driven by 3D Wire Parameters' : 'Wire Parameter…'}
        onClick={wire.open}
        className={`shrink-0 rounded p-1 focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-50 ${wire.driven ? 'text-sky-300' : 'text-slate-400 hover:text-slate-100'}`}>
        <WelcomeIcon name="link" size={13} />
      </button>}
    </span>
    <span className={`${layout === 'row' ? 'w-36 max-w-[67%] shrink-0' : 'w-full'} flex items-center gap-1`}>
      <ScrubInput value={display} onChange={onChange} step={step} min={min} max={max} disabled={disabled || wire?.driven} commitScrubOnRelease={commitScrubOnRelease ?? commitAnimationScrub}
        integer={integer} clampInput={clampInput} resetValue={resetValue} fieldLabel={unit ? `${label} (${unit})` : label} className="text-right" />
      {displayUnit && <span aria-hidden="true" className="shrink-0 text-gray-400">
        {displayUnit === 'degrees' || displayUnit === 'deg' ? '°' : displayUnit}
      </span>}
      {keyPath && <ModelKeyButton path={keyPath} />}
    </span>
  </div>
}
