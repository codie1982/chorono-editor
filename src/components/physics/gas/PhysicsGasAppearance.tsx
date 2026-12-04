'use client'

import ColorInput from '@/components/inputs/ColorInput'
import { assertGasLook, DEFAULT_FLAME_LOOK, DEFAULT_GAS_LOOK, GAS_DEFAULT_COLOR, type FlameLook, type GasLook } from '@/lib/simulation/gas/PhysicsGasAuthoring'
import type { Layer } from '@/lib/types'
import { labelClass, PhysicsFieldset } from '../PhysicsFormControls'
import { GasNumberField } from './PhysicsGasFields'

/** Edit the output's material without replacing the accepted physical cache.
 * Depth has metres and extinction has square metres per kilogram. */
export function PhysicsGasAppearance({ layer, flameVisible, disabled, onChange }: {
  layer: Layer
  flameVisible: boolean
  disabled: boolean
  onChange(layer: Layer): void
}) {
  const look = layer.gasLook ?? DEFAULT_GAS_LOOK
  /** Publish bounded optics through the normal undoable layer update. */
  const updateLook = (patch: Partial<GasLook>) => {
    const gasLook = { ...look, ...patch }
    assertGasLook(gasLook)
    onChange({ ...layer, gasLook })
  }
  const flame = look.flame ?? DEFAULT_FLAME_LOOK
  /** Keep optical emission separate from the physical reaction parameters. */
  const updateFlame = (patch: Partial<FlameLook>) => updateLook({ flame: { ...flame, ...patch } })
  return <PhysicsFieldset title="Appearance">
    <span className={labelClass}>Output color</span>
    <ColorInput fieldLabel="Smoke output color" value={layer.style?.fill?.color ?? GAS_DEFAULT_COLOR}
      disabled={disabled} onChange={color => onChange({
        ...layer, style: { ...layer.style, fill: { ...layer.style?.fill, type: 'solid', color } },
      })} />
    <div className="grid grid-cols-2 gap-2">
      <GasNumberField label="Extinction" unit="m²/kg" value={look.extinctionM2Kg} min={0} max={50}
        step={.1} disabled={disabled} onChange={extinctionM2Kg => updateLook({ extinctionM2Kg })} />
      <GasNumberField label="Volume depth" unit="m" value={look.depthM} min={.001} max={100}
        step={.01} disabled={disabled} onChange={depthM => updateLook({ depthM })} />
    </div>
    {flameVisible && <fieldset className="space-y-2 border-t border-gray-700 pt-2">
      <legend className="pr-2 font-medium text-gray-200">Flame light</legend>
      <span className={labelClass}>Flame color</span>
      <ColorInput fieldLabel="Flame color" value={flame.color} disabled={disabled}
        onChange={color => updateFlame({ color })} />
      <GasNumberField label="Flame gain" unit="×" value={flame.gain} min={0} max={20} step={.1}
        disabled={disabled} onChange={gain => updateFlame({ gain })} />
    </fieldset>}
    <p className="leading-5 text-gray-400">The material uses the applied Smoke cache.</p>
  </PhysicsFieldset>
}
