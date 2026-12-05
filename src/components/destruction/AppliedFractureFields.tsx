import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { PhysicsFieldset, labelClass } from '@/components/physics/PhysicsFormControls'
import type { AppliedFractureBakeInput } from '@/lib/physics/AppliedFractureBakeCompiler'
import type { FractureBondDefaults } from '@/lib/types/fractureCluster'

type RadialImpulse = NonNullable<AppliedFractureBakeInput['radialImpulse']>

export interface AppliedFractureDraft {
  readonly triggerKind: AppliedFractureBakeInput['trigger']['kind']
  readonly timeMs: number
  readonly minimumSpeed: number
  readonly colliderLayerIds: readonly string[]
  readonly waitForTrigger: boolean
  readonly explosion: boolean
  readonly radialImpulse: RadialImpulse
  readonly bonds: boolean
  readonly bondDefaults: FractureBondDefaults
}

/** Expose only fields relevant to the active trigger and optional effects.
 * All changes edit a local draft. Start/Apply use the shared job controller. */
export function AppliedFractureFields({ value, onChange, colliders, stepMs, durationMs }: {
  value: AppliedFractureDraft
  onChange(patch: Partial<AppliedFractureDraft>): void
  colliders: readonly { readonly id: string; readonly name: string }[]
  stepMs: number
  durationMs: number
}) {
  const radial = value.radialImpulse
  const updateRadial = (patch: Partial<RadialImpulse>) => onChange({ radialImpulse: { ...radial, ...patch } })
  const updateBond = (patch: Partial<FractureBondDefaults>) => onChange({ bondDefaults: { ...value.bondDefaults, ...patch } })
  return <>
    <PhysicsFieldset title="Trigger">
      <label className={labelClass}>Fracture trigger
        <SelectControl aria-label="Fracture trigger" className="min-h-9 w-full" value={value.triggerKind}
          onChange={event => onChange({ triggerKind: event.target.value === 'impact' ? 'impact' : 'time' })}>
          <option value="time">Time</option>
          <option value="impact">Impact</option>
        </SelectControl>
      </label>
      {value.triggerKind === 'time' ? <>
        <SimulationField label="Trigger time" unit="ms" value={value.timeMs}
          min={stepMs} max={durationMs} step={stepMs} onChange={timeMs => onChange({ timeMs })} />
        <p className="text-gray-400">From simulation start. Snaps to the nearest solver step.</p>
      </>
        : <>
          <SimulationField label="Minimum impact speed" unit="px/s" value={value.minimumSpeed} min={0}
            onChange={minimumSpeed => onChange({ minimumSpeed })} />
          <div className="max-h-32 space-y-1 overflow-y-auto">
            {colliders.map(body => <SimulationToggle key={body.id} label={body.name} accessibleName={`Impact collider: ${body.name}`}
              checked={value.colliderLayerIds.includes(body.id)} onChange={checked => onChange({
                colliderLayerIds: checked ? [...value.colliderLayerIds, body.id] : value.colliderLayerIds.filter(id => id !== body.id),
              })} />)}
            {!colliders.length && <p className="text-gray-400">Add a Dynamic or Kinematic collider in Physics Scene.</p>}
          </div>
        </>}
      <SimulationToggle label="Wait for trigger" checked={value.waitForTrigger}
        onChange={waitForTrigger => onChange({ waitForTrigger })} />
    </PhysicsFieldset>
    <PhysicsFieldset title="Explosion and bonds">
      <SimulationToggle label="Explosion" checked={value.explosion} onChange={explosion => onChange({ explosion })} />
      {value.explosion && <div className="grid grid-cols-2 gap-2">
        <SimulationField label="Center X" unit="px" value={radial.centerWorldPx.x}
          onChange={x => updateRadial({ centerWorldPx: { ...radial.centerWorldPx, x } })} />
        <SimulationField label="Center Y" unit="px" value={radial.centerWorldPx.y}
          onChange={y => updateRadial({ centerWorldPx: { ...radial.centerWorldPx, y } })} />
        <SimulationField label="Radius" unit="px" value={radial.radiusPx} min={0.001}
          onChange={radiusPx => updateRadial({ radiusPx })} />
        <SimulationField label="Impulse" unit="N·s" value={radial.impulseNewtonSeconds} min={0} step={0.1}
          onChange={impulseNewtonSeconds => updateRadial({ impulseNewtonSeconds })} />
        <SimulationField label="Falloff" unit="power" value={radial.falloff} min={0.001} step={0.1}
          onChange={falloff => updateRadial({ falloff })} />
      </div>}
      <SimulationToggle label="Bonds" checked={value.bonds} onChange={bonds => onChange({ bonds })} />
      {value.bonds && <div className="grid grid-cols-2 gap-2">
        <SimulationField label="Impulse strength" unit="solver units" value={value.bondDefaults.impulseStrength} min={0.0001}
          step={0.1} onChange={impulseStrength => updateBond({ impulseStrength })} />
        <SimulationField label="Damage threshold" unit="damage" value={value.bondDefaults.damageThreshold} min={0.0001}
          step={0.1} onChange={damageThreshold => updateBond({ damageThreshold })} />
        <SimulationField label="Damage decay" unit="1/s" value={value.bondDefaults.damageDecayPerSecond} min={0}
          step={0.01} onChange={damageDecayPerSecond => updateBond({ damageDecayPerSecond })} />
        <SimulationField label="Speed contribution" unit="ratio" value={value.bondDefaults.relativeNormalSpeedScale} min={0}
          step={0.01} onChange={relativeNormalSpeedScale => updateBond({ relativeNormalSpeedScale })} />
        <SimulationField label="Bond variation" unit="ratio" value={value.bondDefaults.variation} min={0} max={1}
          step={0.01} onChange={variation => updateBond({ variation })} />
        <SimulationField label="Bond seed" unit="integer" value={value.bondDefaults.seed} min={0} max={0xffffffff}
          integer onChange={seed => updateBond({ seed })} />
      </div>}
    </PhysicsFieldset>
  </>
}

/** Shared numeric editor with a visible unit and the matching accessible name. */
function SimulationField({ label, unit, ...field }: {
  label: string; unit: string; value: number; onChange(value: number): void
  min?: number; max?: number; step?: number; integer?: boolean
}) {
  return <label className={labelClass}>
    <span className="flex justify-between gap-2"><span>{label}</span><span className="text-gray-400">{unit}</span></span>
    <ScrubInput fieldLabel={`${label} (${unit})`} {...field} />
  </label>
}

/** Keep toggles native so they work by click, keyboard and assistive technology. */
function SimulationToggle({ label, accessibleName, checked, onChange }: {
  label: string; accessibleName?: string; checked: boolean; onChange(checked: boolean): void
}) {
  return <label className="flex min-h-8 items-center gap-2 text-gray-200">
    <CheckboxControl aria-label={accessibleName ?? label} checked={checked} onChange={event => onChange(event.target.checked)} />
    {label}
  </label>
}
