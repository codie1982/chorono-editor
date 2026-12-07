'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import type { PhysicsRegionPx } from '@/lib/types/physics'
import { labelClass } from './PhysicsFormControls'

const dimensions = [
  { key: 'x', label: 'X', min: -32768, max: 32768 },
  { key: 'y', label: 'Y', min: -32768, max: 32768 },
  { key: 'width', label: 'Width', min: 1, max: 16384 },
  { key: 'height', label: 'Height', min: 1, max: 16384 },
] as const

/** Edit a composition-pixel rectangle with source-qualified accessible labels. */
export function PhysicsRegionFields({ label, value, disabled, onChange }: {
  label: string
  value: PhysicsRegionPx
  disabled: boolean
  onChange(value: PhysicsRegionPx): void
}) {
  return <div className="grid grid-cols-2 gap-2">
    {dimensions.map(({ key, label: axis, min, max }) => <label key={key} className={labelClass}>
      <span className="flex justify-between gap-2"><span>{axis}</span><span>px</span></span>
      <ScrubInput fieldLabel={`${label} ${axis}`} value={value[key]} min={min} max={max}
        step={1} disabled={disabled} onChange={number => onChange({ ...value, [key]: number })} />
    </label>)}
  </div>
}
