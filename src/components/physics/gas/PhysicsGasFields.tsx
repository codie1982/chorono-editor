'use client'

import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { PhysicsGasAuthoring } from '@/lib/types/physics'
import { labelClass, PhysicsFieldset, toggleRowClass } from '../PhysicsFormControls'
import { PhysicsRegionFields } from '../PhysicsRegionFields'

const emitterFields = [
  { key: 'smokePerSecond', label: 'Smoke emission', unit: 'kg/m³/s', min: 0, max: 20, step: .05 },
  { key: 'heatPerSecond', label: 'Heat emission', unit: 'K/s', min: 0, max: 4000, step: 5 },
  { key: 'emitterVelocityX', label: 'Emitter velocity X', unit: 'px/s', min: -4096, max: 4096, step: 1 },
  { key: 'emitterVelocityY', label: 'Emitter velocity Y', unit: 'px/s', min: -4096, max: 4096, step: 1 },
] as const

const flowFields = [
  { key: 'ambientK', label: 'Ambient temperature', unit: 'K', min: 1, max: 2000, step: 1 },
  { key: 'thermalLift', label: 'Thermal lift', unit: 'm/s²/K', min: 0, max: 2, step: .001 },
  { key: 'smokeWeight', label: 'Smoke weight', unit: 'm/s² per kg/m³', min: 0, max: 50, step: .01 },
  { key: 'smokeDecay', label: 'Smoke decay', unit: '1/s', min: 0, max: 20, step: .05 },
  { key: 'cooling', label: 'Cooling', unit: '1/s', min: 0, max: 20, step: .05 },
] as const

/** Display only authored Smoke inputs. Domain and inlet coordinates use
 * composition pixels. Transport quantities use the declared physical units. */
export function PhysicsGasFields({ gas, disabled, onChange }: {
  gas: PhysicsGasAuthoring
  disabled: boolean
  onChange(patch: Partial<PhysicsGasAuthoring>): void
}) {
  return <>
    <PhysicsFieldset title="Domain">
      <PhysicsRegionFields label="Domain" value={gas.domainPx} disabled={disabled}
        onChange={domainPx => onChange({ domainPx })} />
      <div className="grid grid-cols-2 gap-2">
        <GasNumberField label="Cell size" unit="px" value={gas.cellSizePx} min={2} max={64} step={1}
          disabled={disabled} onChange={cellSizePx => onChange({ cellSizePx })} />
      </div>
      <label className={toggleRowClass}>
        <CheckboxControl checked={gas.openTop} disabled={disabled}
          onChange={event => onChange({ openTop: event.target.checked })} />
        Open top boundary
      </label>
    </PhysicsFieldset>
    <PhysicsFieldset title="Emitter">
      <PhysicsRegionFields label="Emitter" value={gas.emitterPx} disabled={disabled}
        onChange={emitterPx => onChange({ emitterPx })} />
      <div className="grid grid-cols-2 gap-2">
        {emitterFields.map(({ key, ...field }) => <GasNumberField key={key} {...field}
          value={gas[key]} disabled={disabled} onChange={value => onChange({ [key]: value })} />)}
      </div>
    </PhysicsFieldset>
    <PhysicsFieldset title="Flow">
      <div className="grid grid-cols-2 gap-2">
        {flowFields.map(({ key, ...field }) => <GasNumberField key={key} {...field}
          value={gas[key]} disabled={disabled} onChange={value => onChange({ [key]: value })} />)}
      </div>
    </PhysicsFieldset>
  </>
}

/** Reuse the editor number control and pair each visible field with its unit. */
export function GasNumberField({ label, unit, ...props }: {
  label: string
  unit: string
  value: number
  disabled: boolean
  min: number
  max: number
  step: number
  onChange(value: number): void
}) {
  return <label className={labelClass}>
    <span className="flex flex-wrap justify-between gap-x-2"><span>{label}</span><span>{unit}</span></span>
    <ScrubInput {...props} fieldLabel={label} />
  </label>
}
