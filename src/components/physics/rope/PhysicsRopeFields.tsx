import { useEffect, useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { MAX_ROPE_SEGMENTS, ropeRestLengthPx } from '@/lib/simulation/rope/PhysicsRopeAuthoring'
import type { Layer } from '@/lib/types'
import type { PhysicsRopeAuthoring, PhysicsRopePin } from '@/lib/types/physics'
import { PhysicsFieldset, labelClass } from '../PhysicsFormControls'
import { meshPhysicsButtonClass } from '../PhysicsMeshBakeControls'

export type RopeEndpoint = 'start' | 'end'
type RopePoint = PhysicsRopeAuthoring['restStartPx']

const scalarFields = [
  { key: 'segments', label: 'Segments', min: 1, max: MAX_ROPE_SEGMENTS, step: 1, integer: true },
  { key: 'widthPx', label: 'Width', unit: 'local px', min: 0.1, max: 512, step: 0.5 },
  { key: 'nodeMassKg', label: 'Node Mass', unit: 'kg', min: 0.000001, max: 100000, step: 0.01 },
  { key: 'iterations', label: 'Iterations', min: 1, max: 32, step: 1, integer: true },
  { key: 'stretchCompliance', label: 'Stretch Compliance', unit: 'm/N', min: 0, max: 100, step: 0.000005 },
  { key: 'bendCompliance', label: 'Bend Compliance', unit: 'm/N', min: 0, max: 100, step: 0.001 },
  { key: 'dampingPerSecond', label: 'Damping', unit: '1/s', min: 0, max: 100, step: 0.1 },
] as const

/** Author Rope topology, material and two explicit anchor policies. All
 * values use the domain units and publish through the panel's editor command. */
export function PhysicsRopeFields({ rope, layers, disabled, onChange, onPickEndpoint }: {
  rope: PhysicsRopeAuthoring
  layers: readonly Layer[]
  disabled: boolean
  onChange(rope: PhysicsRopeAuthoring): void
  onPickEndpoint(endpoint: RopeEndpoint, ownerWindow: Window | null): void
}) {
  const update = (patch: Partial<PhysicsRopeAuthoring>) => onChange({ ...rope, ...patch })
  const anchors = layers.filter(layer => layer.id !== rope.layerId && !layer.parentId && !layer.instanceOf && !layer.hidden)
  return <>
    <EndpointFields key={`${rope.id}:start`} name="Start" point={rope.restStartPx} pin={rope.startPin}
      anchors={anchors} disabled={disabled} onPoint={restStartPx => update({ restStartPx })}
      onPin={startPin => update({ startPin })} onPick={ownerWindow => onPickEndpoint('start', ownerWindow)} />
    <EndpointFields key={`${rope.id}:end`} name="End" point={rope.restEndPx} pin={rope.endPin}
      anchors={anchors} disabled={disabled} onPoint={restEndPx => update({ restEndPx })}
      onPin={endPin => update({ endPin })} onPick={ownerWindow => onPickEndpoint('end', ownerWindow)} />
    <PhysicsFieldset title="Rope settings">
      <div className="grid grid-cols-2 gap-2">
        {scalarFields.map(({ key, ...field }) => <RopeNumberField key={key} {...field} value={rope[key]} disabled={disabled}
          onChange={value => update({ [key]: value })} />)}
        <RopeNumberField label="Rest Length" unit="local px" value={ropeRestLengthPx(rope)} min={0.1} max={100000}
          disabled={disabled} onChange={restLengthPx => update({ restLengthPx })} />
        <RopeNumberField label="Initial Velocity X" unit="px/s" value={rope.initialVelocityPxPerSecond.x} disabled={disabled}
          onChange={x => update({ initialVelocityPxPerSecond: { ...rope.initialVelocityPxPerSecond, x } })} />
        <RopeNumberField label="Initial Velocity Y" unit="px/s" value={rope.initialVelocityPxPerSecond.y} disabled={disabled}
          onChange={y => update({ initialVelocityPxPerSecond: { ...rope.initialVelocityPxPerSecond, y } })} />
      </div>
      <button type="button" className={meshPhysicsButtonClass} disabled={disabled || rope.restLengthPx === undefined}
        onClick={() => update({ restLengthPx: undefined })}>Use End-to-End Length</button>
    </PhysicsFieldset>
  </>
}

/** A pending Layer choice is transient until the user picks a concrete anchor. */
function EndpointFields({ name, point, pin, anchors, disabled, onPoint, onPin, onPick }: {
  name: 'Start' | 'End'; point: RopePoint; pin: PhysicsRopePin; anchors: readonly Layer[]; disabled: boolean
  onPoint(point: RopePoint): void; onPin(pin: PhysicsRopePin): void; onPick(ownerWindow: Window | null): void
}) {
  const [pending, setPending] = useState(false)
  useEffect(() => setPending(false), [pin])
  const boundLayer = pin.kind === 'layer' ? pin.layerId : ''
  const mode = pending ? 'layer' : pin.kind
  return <PhysicsFieldset title={`${name} endpoint`}>
    <div className="grid grid-cols-2 gap-2">
      <RopeNumberField label={`${name} X`} unit="local px" value={point.x} disabled={disabled}
        onChange={x => onPoint({ ...point, x })} />
      <RopeNumberField label={`${name} Y`} unit="local px" value={point.y} disabled={disabled}
        onChange={y => onPoint({ ...point, y })} />
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <label className={labelClass}>{name} pin
        <SelectControl aria-label={`${name} pin`} value={mode} disabled={disabled} className="min-h-9 w-full"
          onChange={event => {
            const kind = event.target.value
            if (kind === 'layer') setPending(true)
            else { setPending(false); onPin({ kind: kind === 'fixed' ? 'fixed' : 'free' }) }
          }}>
          <option value="free">Free</option>
          <option value="fixed">Fixed</option>
          <option value="layer">Layer</option>
        </SelectControl>
      </label>
      <button type="button" className={meshPhysicsButtonClass} disabled={disabled}
        onClick={event => onPick(event.currentTarget.ownerDocument.defaultView)}>Pick {name}</button>
    </div>
    {mode === 'layer' && <label className={labelClass}>{name} pin layer
      <SelectControl aria-label={`${name} pin layer`} value={boundLayer} disabled={disabled} className="min-h-9 w-full"
        onChange={event => {
          if (event.target.value) { onPin({ kind: 'layer', layerId: event.target.value }); setPending(false) }
        }}>
        <option value="">Choose a layer</option>
        {boundLayer && !anchors.some(layer => layer.id === boundLayer) && <option value={boundLayer}>Layer unavailable</option>}
        {anchors.map(layer => <option key={layer.id} value={layer.id}>{layer.name || layer.id}</option>)}
      </SelectControl>
    </label>}
  </PhysicsFieldset>
}

/** Shared number input with a stable accessible name and visible units. */
function RopeNumberField({ label, unit, ...field }: {
  label: string; unit?: string; value: number; onChange(value: number): void; disabled: boolean
  min?: number; max?: number; step?: number; integer?: boolean
}) {
  return <label className={labelClass}>
    <span className="flex justify-between gap-2"><span>{label}</span>{unit && <span>{unit}</span>}</span>
    <ScrubInput fieldLabel={`Rope ${label}`} {...field} />
  </label>
}
