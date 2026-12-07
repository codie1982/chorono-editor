'use client'

import { useId } from 'react'
import ColorInput from '@/components/inputs/ColorInput'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { FLUID_DEFAULT_COLOR } from '@/lib/simulation/fluid/PhysicsFluidAuthoring'
import { assertFluidSurfaceSettings, defaultFluidSurfaceSettings,
  type FluidSurfaceSettings } from '@/lib/simulation/fluid/surface/FluidSurfaceSettings'
import type { Layer } from '@/lib/types'
import { labelClass, PhysicsFieldset, toggleRowClass } from '../PhysicsFormControls'

const fields = [
  { key: 'radiusPx', label: 'Surface radius', unit: 'px', min: 1, max: 256, step: 0.5 },
  { key: 'threshold', label: 'Iso threshold', min: 0.002, max: 4, step: 0.002 },
  { key: 'viewportCellPx', label: 'Viewport cell', unit: 'px', min: 0.5, max: 64, step: 0.5 },
  { key: 'finalCellPx', label: 'Final cell', unit: 'px', min: 0.5, max: 64, step: 0.5 },
] as const

/** Edit only the Liquid output layer's appearance. Surface reconstruction
 * consumes the applied cache and preserves the same output color. An off
 * toggle retains the previously authored tuning for a later re-enable. */
export function PhysicsFluidAppearance({ layer, spacingPx, disabled, onChange }: {
  layer: Layer
  spacingPx: number
  disabled: boolean
  onChange(layer: Layer): void
}) {
  const info = useId()
  const surface = layer.fluidSurface ?? defaultFluidSurfaceSettings(spacingPx)
  /** Publish a bounded appearance edit through the caller's editor command. */
  const updateSurface = (patch: Partial<FluidSurfaceSettings>) => {
    const fluidSurface = { ...surface, ...patch }
    assertFluidSurfaceSettings(fluidSurface)
    onChange({ ...layer, fluidSurface })
  }
  return <PhysicsFieldset title="Appearance">
    <span className={labelClass}>Output color</span>
    <ColorInput fieldLabel="Liquid output color" value={layer.style?.fill?.color ?? FLUID_DEFAULT_COLOR}
      disabled={disabled} onChange={color => onChange({
        ...layer, style: { ...layer.style, fill: { ...layer.style?.fill, type: 'solid', color } },
      })} />
    <label className={toggleRowClass}>
      <CheckboxControl checked={surface.enabled} disabled={disabled} aria-describedby={info}
        onChange={event => updateSurface({ enabled: event.target.checked })} />
      Metaball surface
    </label>
    <p id={info} className="leading-5 text-gray-400">
      {surface.enabled && !layer.fluidPlayback ? 'Apply a Liquid bake to see the surface on Canvas.'
        : 'The surface uses the applied Liquid bake and the layer output color.'}
    </p>
    {surface.enabled && <div className="grid grid-cols-2 gap-2">
      {fields.map(({ key, label, ...field }) => <label key={key} className={labelClass}>
        <span className="flex justify-between gap-2"><span>{label}</span>{'unit' in field && <span>{field.unit}</span>}</span>
        <ScrubInput fieldLabel={label} value={surface[key]} min={field.min} max={field.max} step={field.step}
          disabled={disabled} onChange={value => updateSurface({ [key]: value })} />
      </label>)}
    </div>}
  </PhysicsFieldset>
}
