'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { physicsBodyAreaSquareMeters } from '@/lib/physics/worldAuthoring'
import type { Layer } from '@/lib/types'
import type { PhysicsWorldBody } from '@/lib/types/physics'
import { inputClass, labelClass, PhysicsFieldset } from './PhysicsFormControls'

/** Controls for the selected explicit body, using one validated source edit per
 * value. Matter converts the authored SI density at bake time from the shared
 * world scale. A stored mass is resolved from current geometry on each bake.
 */
export function PhysicsBodySettings({ body, layer, pixelsPerMeter, onChange }: {
  readonly body: PhysicsWorldBody
  readonly layer: Layer
  readonly pixelsPerMeter: number
  onChange(body: PhysicsWorldBody): void
}) {
  const { material, initialVelocityPxPerSecond: velocity } = body
  const dynamic = body.motionType === 'dynamic'
  const area = physicsBodyAreaSquareMeters(layer, pixelsPerMeter)
  const mass = body.massKg ?? material.densityKgPerSquareMeter * area
  const filter = body.collisionFilter ?? { category: 1, mask: 0xffff }
  return <PhysicsFieldset title={layer.name}>
    <p className="text-gray-400">Collider · {body.collider === 'circle' ? 'Circle' : 'Rectangle'}</p>
    <div className="grid grid-cols-2 gap-2">
      <BodyNumber label="Friction" value={material.friction} min={0} max={1}
        onChange={friction => onChange({ ...body, material: { ...material, friction } })} />
      <BodyNumber label="Restitution" value={material.restitution} min={0} max={1}
        onChange={restitution => onChange({ ...body, material: { ...material, restitution } })} />
    </div>
    {dynamic && <>
      <label className={labelClass}>Mass source
        <SelectControl className={inputClass} aria-label="Mass source" value={body.massKg === undefined ? 'density' : 'mass'}
          onChange={event => {
            if (event.target.value === 'mass' && mass > 0) onChange({ ...body, massKg: mass })
            if (event.target.value === 'density') {
              const { massKg: _mass, ...densityBody } = body
              onChange({ ...densityBody, material: {
                ...material, densityKgPerSquareMeter: area > 0 ? mass / area : material.densityKgPerSquareMeter,
              } })
            }
          }}>
          <option value="density">Density</option><option value="mass" disabled={area <= 0}>Mass</option>
        </SelectControl>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {body.massKg !== undefined ? <BodyNumber label="Mass (kg)" value={body.massKg} min={0.001}
          onChange={massKg => onChange({ ...body, massKg })} /> :
          <BodyNumber label="Density (kg/m²)" value={material.densityKgPerSquareMeter} min={0.001}
            onChange={densityKgPerSquareMeter => onChange({ ...body, material: { ...material, densityKgPerSquareMeter } })} />}
        <BodyNumber label="Air friction" value={material.airFriction} min={0} max={0.999}
          onChange={airFriction => onChange({ ...body, material: { ...material, airFriction } })} />
        <BodyNumber label="Velocity X (px/s)" value={velocity.x}
          onChange={x => onChange({ ...body, initialVelocityPxPerSecond: { ...velocity, x } })} />
        <BodyNumber label="Velocity Y (px/s)" value={velocity.y}
          onChange={y => onChange({ ...body, initialVelocityPxPerSecond: { ...velocity, y } })} />
        <BodyNumber label="Angular velocity (°/s)" value={body.initialAngularVelocityDegPerSecond}
          onChange={initialAngularVelocityDegPerSecond => onChange({ ...body, initialAngularVelocityDegPerSecond })} />
      </div>
      <output className="text-gray-400" aria-label="Resolved body mass">{Number(mass.toPrecision(5))} kg</output>
      <label className={labelClass}>Initial activation
        <SelectControl className={inputClass} aria-label="Initial activation"
          value={body.initialActivation ?? 'immediately'} onChange={event => onChange({ ...body,
            initialActivation: event.target.value === 'onImpact' ? 'onImpact' : 'immediately' })}>
          <option value="immediately">Immediately</option><option value="onImpact">On Impact</option>
        </SelectControl>
      </label>
    </>}
    <BodyNumber label="Collision group" value={Math.log2(filter.category) + 1} integer min={1} max={16}
      onChange={group => onChange({ ...body, collisionFilter: { ...filter, category: 1 << (group - 1) } })} />
    <fieldset className="grid grid-cols-4 gap-1 rounded border border-gray-700 p-2">
      <legend className="px-1">Collides with groups</legend>
      {Array.from({ length: 16 }, (_, index) => {
        const bit = 1 << index
        return <label key={bit} className="flex min-h-8 items-center gap-1">
          <CheckboxControl aria-label={`Collide with group ${index + 1}`} checked={Boolean(filter.mask & bit)}
            onChange={event => onChange({ ...body, collisionFilter: {
              ...filter, mask: event.target.checked ? filter.mask | bit : filter.mask & ~bit,
            } })} />{index + 1}
        </label>
      })}
    </fieldset>
  </PhysicsFieldset>
}

/** Use the shared numeric draft and scrub behavior so typed values commit
 * once and native field constraints apply consistently with other panels. */
function BodyNumber({ label, value, onChange, min, max, integer }: {
  label: string; value: number; onChange(value: number): void; min?: number; max?: number; integer?: boolean
}) {
  return <label className={labelClass}>{label}
    <ScrubInput fieldLabel={label} value={value} min={min} max={max} step={integer ? 1 : 0.01} integer={integer}
      onChange={onChange} />
  </label>
}
