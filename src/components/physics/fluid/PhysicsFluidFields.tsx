'use client'

import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { PhysicsFluidAuthoring } from '@/lib/types/physics'
import { labelClass, PhysicsFieldset, toggleRowClass } from '../PhysicsFormControls'
import { PhysicsRegionFields } from '../PhysicsRegionFields'
import { initialFluidDrain } from './PhysicsFluidBounds'

interface Props {
  fluid: PhysicsFluidAuthoring
  disabled: boolean
  onChange(patch: Partial<PhysicsFluidAuthoring>): void
}

const emitterFields = [
  { key: 'rate', label: 'Particles per second', unit: '1/s', min: 0, max: 512, step: 1 },
  { key: 'initialCount', label: 'Initial particles', min: 0, max: 512, step: 1, integer: true },
  { key: 'seed', label: 'Liquid seed', min: 0, max: 4294967295, step: 1, integer: true },
] as const
const solverFields = [
  { key: 'spacingPx', label: 'Particle spacing', unit: 'px', min: 1, max: 512, step: 0.5 },
  { key: 'restDensityKgM2', label: 'Liquid density', unit: 'kg/m²', min: 0.01, max: 10000, step: 0.1 },
  { key: 'iterations', label: 'Liquid iterations', min: 1, max: 12, step: 1, integer: true },
] as const

/** Edit authored Liquid source bounds, inlet/outlet and solver resolution.
 * Spacing and rectangle interactions use composition pixels. */
export function PhysicsFluidFields({ fluid, disabled, onChange }: Props) {
  return <>
    <PhysicsFieldset title="Container">
      <PhysicsRegionFields label="Container" value={fluid.boundsPx} disabled={disabled}
        onChange={boundsPx => onChange({ boundsPx })} />
    </PhysicsFieldset>
    <PhysicsFieldset title="Emitter">
      <PhysicsRegionFields label="Emitter" value={fluid.emitterPx} disabled={disabled}
        onChange={rect => onChange({ emitterPx: { ...fluid.emitterPx, ...rect } })} />
      <div className="grid grid-cols-2 gap-2">
        {emitterFields.map(({ key, label, ...field }) => <FluidNumber key={key} label={label}
          value={fluid.emitterPx[key]} disabled={disabled} {...field}
          onChange={value => onChange({ emitterPx: { ...fluid.emitterPx, [key]: value } })} />)}
      </div>
    </PhysicsFieldset>
    <PhysicsFieldset title="Drain">
      <label className={toggleRowClass}>
        <CheckboxControl checked={!!fluid.drainPx} disabled={disabled}
          onChange={event => onChange({ drainPx: event.target.checked ? initialFluidDrain(fluid.boundsPx) : undefined })} />
        Enable drain
      </label>
      {fluid.drainPx && <PhysicsRegionFields label="Drain" value={fluid.drainPx} disabled={disabled}
        onChange={drainPx => onChange({ drainPx })} />}
    </PhysicsFieldset>
    <PhysicsFieldset title="Liquid settings">
      <div className="grid grid-cols-2 gap-2">
        {solverFields.map(({ key, label, ...field }) => <FluidNumber key={key} label={label}
          value={fluid[key]} disabled={disabled} {...field} onChange={value => onChange({ [key]: value })} />)}
      </div>
    </PhysicsFieldset>
  </>
}

/** Preserve normal numeric entry, keyboard stepping and accessible field labels. */
function FluidNumber({ label, unit, ...props }: {
  label: string
  unit?: string
  value: number
  disabled: boolean
  min: number
  max: number
  step: number
  integer?: boolean
  onChange(value: number): void
}) {
  return <label className={labelClass}>
    <span className="flex justify-between gap-2"><span>{label}</span>{unit && <span>{unit}</span>}</span>
    <ScrubInput {...props} fieldLabel={label} />
  </label>
}
