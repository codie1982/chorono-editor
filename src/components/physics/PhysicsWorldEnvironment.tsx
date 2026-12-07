import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import { helperLabels } from '@/lib/geometry/guides/ViewportMeasurement'
import { isPhysicsHelperKind } from '@/lib/geometry/guides/physicsHelper'
import type { PhysicsWorldEdit } from '@/lib/physics/worldAuthoring'
import type { ChronoScene } from '@/lib/types'
import { PhysicsFieldset, PhysicsInlineNotice, toggleRowClass } from './PhysicsFormControls'

/** Renders persistent world/helper references. Missing members stay visible
 * until removed or restored, so a deleted collider cannot be silently replaced.
 */
export function PhysicsWorldEnvironment({ scene, onEdit }: {
  readonly scene: ChronoScene
  onEdit(edit: PhysicsWorldEdit): void
}) {
  const attached = new Set(scene.physics?.world?.helperIds ?? [])
  const available = scene.editorGuides?.helpers?.filter(helper => isPhysicsHelperKind(helper.kind)) ?? []
  const ids = new Set(available.map(helper => helper.id))
  const missing = Array.from(attached).filter(id => !ids.has(id))
  return <PhysicsFieldset title="Fields & Colliders">
    {!available.length && !missing.length && <PhysicsInlineNotice>
      Add Ground, Collider, Gravity or Wind from Add → Helpers.
    </PhysicsInlineNotice>}
    {available.map(helper => {
      const label = helperLabels[helper.kind]
      const position = helper.points[0]
      return <label key={helper.id} className={toggleRowClass}>
        <CheckboxControl checked={attached.has(helper.id)}
          onChange={event => onEdit({ kind: 'helper', helperId: helper.id, enabled: event.target.checked })} />
        <span>{label} · {Math.round(position.x)}, {Math.round(position.y)} px</span>
      </label>
    })}
    {missing.map(id => <label key={id} className={toggleRowClass}>
      <CheckboxControl checked onChange={() => onEdit({ kind: 'helper', helperId: id, enabled: false })} />
      <span className="text-amber-300">Missing helper · {id}</span>
    </label>)}
  </PhysicsFieldset>
}
