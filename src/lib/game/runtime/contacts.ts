import type { Bounds } from '@/lib/geometry/Bounds'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { sweepBoxInterior, strictlyInsideBox, type MovementLeg } from './kinematicCollision'

export interface GameSensor {
  readonly id: string
  readonly worldBox: Bounds
  readonly priority: number
}

export interface GameEvent {
  readonly type: 'enter' | 'exit' | 'interact'
  readonly tick: number
  readonly actorId: string
  readonly targetId: string
}

/** Compare persistent IDs by code units, independent of host locale. */
function compareIds(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0 }

/** Resolve swept sensor contacts on the accepted polyline. Track interior
 * overlap between ticks and retain every crossing, even if both endpoints of
 * the tick are outside. Order by time, then ID, then crossing order for a pair.
 * The interaction target is selected from the final overlap set.
 */
export function sampleGameContacts(
  actorId: string, tick: number, activeBefore: ReadonlySet<string>, legs: readonly MovementLeg[],
  position: Vec2, sensors: readonly GameSensor[],
) {
  const activeAfter = new Set<string>()
  const contacts: Array<{ event: GameEvent; fraction: number }> = []
  let target: GameSensor | undefined
  let targetDistance = Infinity
  for (const sensor of sensors) {
    let inside = activeBefore.has(sensor.id)
    const record = (type: 'enter' | 'exit', fraction: number) => {
      contacts.push({ event: { type, tick, actorId, targetId: sensor.id }, fraction })
      inside = type === 'enter'
    }
    for (const leg of legs) {
      const contact = sweepBoxInterior(leg.origin, leg.delta, sensor.worldBox)
      if (!contact) {
        if (inside) record('exit', leg.start)
        continue
      }
      if (!inside) record('enter', leg.start + leg.duration * contact.enter)
      const end = { x: leg.origin.x + leg.delta.x, y: leg.origin.y + leg.delta.y }
      if (!strictlyInsideBox(sensor.worldBox, end)) record('exit', leg.start + leg.duration * contact.exit)
    }
    if (!inside) continue
    activeAfter.add(sensor.id)
    const distance = Math.hypot(sensor.worldBox.cx - position.x, sensor.worldBox.cy - position.y)
    if (!target || sensor.priority > target.priority || sensor.priority === target.priority
      && (distance < targetDistance || distance === targetDistance && compareIds(sensor.id, target.id) < 0)) {
      target = sensor
      targetDistance = distance
    }
  }
  contacts.sort((a, b) => a.fraction - b.fraction || compareIds(a.event.targetId, b.event.targetId))
  return { activeAfter, events: contacts.map(({ event }) => event), targetId: target?.id }
}
