'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import type { Layer } from '@/lib/types'
import type { ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import { isAccelerationHelperKind, MAX_HELPER_ACCELERATION } from '@/lib/geometry/guides/physicsHelper'
import { MAX_GUIDE_POSITION } from '@/lib/geometry/guides/sceneGuideData'

const geometryKinds: ReadonlySet<Layer['type']> = new Set<Layer['type']>(['shape', 'spline', 'path', 'mesh2d', 'image', 'text'])

/** Edit the portable authoring fields only. Each bound simulation's own
 * profile checks whether it can consume the linked geometry or field. */
export function PhysicsHelperControls({ helper, layers, disabled, onChange }: {
  helper: ViewportHelper; layers: readonly Layer[]; disabled: boolean; onChange(next: ViewportHelper): void
}) {
  if (helper.kind === 'collider') {
    const sourceId = helper.physics?.layerId ?? ''
    const candidates = layers.filter(layer => geometryKinds.has(layer.type))
    return <label className="grid gap-1">Collider geometry
      <SelectControl aria-label="Collider geometry" className="w-full" value={sourceId} disabled={disabled}
        onChange={event => onChange({ ...helper, physics: { layerId: event.target.value || undefined } })}>
        <option value="">Placed rectangle</option>
        {sourceId && !candidates.some(layer => layer.id === sourceId) && <option value={sourceId}>Unavailable layer ({sourceId})</option>}
        {candidates.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
      </SelectControl>
    </label>
  }
  if (!isAccelerationHelperKind(helper.kind)) return null
  const [origin, end] = helper.points
  const dx = end.x - origin.x, dy = end.y - origin.y
  const direction = Math.atan2(dy, dx) * 180 / Math.PI
  const magnitude = helper.physics?.magnitude ?? 0
  const radius = helper.physics?.radiusPx ?? 0
  return <div className="grid grid-cols-1 gap-2 min-[350px]:grid-cols-2">
    <div>Acceleration (m/s²)<ScrubInput fieldLabel="Acceleration (m/s²)" value={magnitude} min={0} max={MAX_HELPER_ACCELERATION}
      step={.1} disabled={disabled} onChange={value => onChange({ ...helper, physics: { ...helper.physics, magnitude: value } })} /></div>
    <div>Direction (°)<ScrubInput fieldLabel="Acceleration direction" value={Number(direction.toFixed(2))} step={1} disabled={disabled} onChange={value => {
      const angle = value * Math.PI / 180, length = Math.hypot(dx, dy)
      onChange({ ...helper, points: [origin, { x: origin.x + Math.cos(angle) * length, y: origin.y + Math.sin(angle) * length }] })
    }} /></div>
    <div className="min-[350px]:col-span-2">Influence radius (px)<ScrubInput fieldLabel="Influence radius (px)" value={radius} min={0}
      max={MAX_GUIDE_POSITION} disabled={disabled} onChange={value => onChange({ ...helper, physics: { ...helper.physics, radiusPx: value || undefined } })} />
      <p className="text-gray-400">0 applies everywhere.</p></div>
  </div>
}
