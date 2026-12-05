'use client'

import { useRef } from 'react'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import { DEFAULT_FLAME_COMBUSTION } from '@/lib/simulation/gas/PhysicsGasAuthoring'
import type { PhysicsFlameCombustion } from '@/lib/types/physics'
import { PhysicsFieldset, toggleRowClass } from '../PhysicsFormControls'
import { GasNumberField } from './PhysicsGasFields'

const fields = [
  { key: 'fuelPerSecond', label: 'Fuel emission', unit: 'fraction/s', min: 0, max: 20, step: .05 },
  { key: 'ignitionK', label: 'Ignition temperature', unit: 'K', min: 1, max: 5000, step: 1 },
  { key: 'burnRate', label: 'Burn rate', unit: '1/s', min: 0, max: 60, step: .1 },
  { key: 'heatReleaseK', label: 'Heat release', unit: 'K per fuel fraction', min: 0, max: 10000, step: 10 },
  { key: 'smokeYield', label: 'Smoke yield', unit: 'kg/kg fuel', min: 0, max: 1, step: .01 },
] as const

/** Enable one optional reaction profile for the same Smoke source. A
 * previously edited profile can be restored during this panel session.
 * Switching off stores no reaction settings in the physical source. */
export function PhysicsGasCombustion({ value, disabled, onChange }: {
  value?: PhysicsFlameCombustion
  disabled: boolean
  onChange(value: PhysicsFlameCombustion | undefined): void
}) {
  const previous = useRef<PhysicsFlameCombustion>()
  return <PhysicsFieldset title="Combustion">
    <label className={toggleRowClass}>
      <CheckboxControl checked={!!value} disabled={disabled} onChange={event => {
        if (event.target.checked) onChange(previous.current ?? DEFAULT_FLAME_COMBUSTION)
        else {
          previous.current = value
          onChange(undefined)
        }
      }} />
      Enable flame
    </label>
    {value && <>
      <p className="leading-5 text-gray-400">Fuel begins to burn when it reaches the ignition temperature.</p>
      <div className="grid grid-cols-2 gap-2">
        {fields.map(({ key, ...field }) => <GasNumberField key={key} {...field}
          value={value[key]} disabled={disabled} onChange={number => onChange({ ...value, [key]: number })} />)}
      </div>
    </>}
  </PhysicsFieldset>
}
