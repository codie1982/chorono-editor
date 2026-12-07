import ScrubInput from '@/components/inputs/ScrubInput'
import { BooleanInput } from '../inputs/BooleanInput'
import type { ReactNode } from 'react'

/** Cohesive numeric form controls for the Array tool. Values are finite source
 * units; labels stay visible and identify the same keyboard-editable inputs. */
export function ArraySection({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="mb-3 border-b border-slate-700 pb-3"><legend className="mb-2 text-xs font-semibold text-slate-300">{title}</legend>{children}</fieldset>
}

/** No rounding/clamping is hidden in this input. The domain validates negative,
 * fractional and excessive counts with a visible diagnostic before Apply. */
export function ArrayNumber({ label, value, onChange, step = 'any', resetValue }: {
  label: string; value: number; onChange: (value: number) => void; step?: number | 'any'; resetValue?: number
}) {
  return <div className="mb-2 grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(4rem,1fr)] items-center gap-2 text-xs text-slate-300">
    <span className="break-words">{label}</span>
    <ScrubInput fieldLabel={`Array ${label}`} value={value} onChange={onChange}
      step={step === 'any' ? 0 : step} sensitivity={step === 'any' ? 1 : step} resetValue={resetValue} />
  </div>
}

/** Vector inputs in the explicitly selected Array coordinate space. */
export function ArrayVector({ label, value, onChange }: { label: string; value: { x: number; y: number }; onChange: (value: { x: number; y: number }) => void }) {
  return <div className="mb-2 grid grid-cols-2 gap-2"><ArrayNumber label={`${label} X`} value={value.x} onChange={x => onChange({ ...value, x })} />
    <ArrayNumber label={`${label} Y`} value={value.y} onChange={y => onChange({ ...value, y })} /></div>
}

/** Boolean field whose native label supplies pointer and keyboard alternatives. */
export function ArrayCheck({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return <BooleanInput label={'Array ' + label} value={checked} disabled={disabled} onChange={onChange} />
}
