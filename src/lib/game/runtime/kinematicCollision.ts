import { Bounds } from '@/lib/geometry/Bounds'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { segmentBoxInterval } from '@/lib/geometry/segmentBoxInterval'

const maxSlides = 4

export interface MovementLeg {
  readonly origin: Vec2
  readonly delta: Vec2
  readonly start: number
  readonly duration: number
}

/** True only within the interior. Touching a box may slide, separate, or graze. */
export function strictlyInsideBox(box: Bounds, point: Vec2): boolean {
  return point.x > box.x && point.x < box.maxX && point.y > box.y && point.y < box.maxY
}

/** Construct a centered, axis-aligned box in Level units, expanded by the
 * moving actor's extents for a point sweep (Minkowski sum of the two boxes).
 */
export function expandedGameBox(center: Vec2, width: number, height: number, playerWidth: number, playerHeight: number): Bounds {
  const w = width + playerWidth
  const h = height + playerHeight
  return new Bounds(center.x - w / 2, center.y - h / 2, w, h)
}

/** Exact slab interval with nonzero interior contact. Parallel motion along an
 * edge and a corner grazed at only one instant create no interior contact.
 */
export function sweepBoxInterior(origin: Vec2, delta: Vec2, box: Bounds) {
  if ((delta.x === 0 && (origin.x <= box.x || origin.x >= box.maxX))
    || (delta.y === 0 && (origin.y <= box.y || origin.y >= box.maxY))) return undefined
  const contact = segmentBoxInterval(origin, delta, box)
  return contact && contact.enter < contact.exit ? contact : undefined
}

/** Move one actor center against fixed, Minkowski-expanded boxes. Starts may
 * touch but must not overlap solids. Solve the first hit, remove the blocked
 * components of the remaining displacement and continue on the wall tangent.
 * Simultaneous face hits block both axes. The path lists the actual legs in
 * chronological order so sensors never sample motion through blocked walls.
 * If the bounded slide loop ends, any residual motion is discarded.
 */
export function moveAgainstBoxes(origin: Vec2, delta: Vec2, solids: readonly Bounds[]) {
  const legs: MovementLeg[] = []
  let position = origin
  let remaining = delta
  let start = 0
  let duration = 1
  for (let slide = 0; slide < maxSlides && (remaining.x !== 0 || remaining.y !== 0); slide++) {
    let fraction = 1
    let blockedX = false
    let blockedY = false
    let contactX = 0
    let contactY = 0
    for (const box of solids) {
      const hit = sweepBoxInterior(position, remaining, box)
      if (!hit || hit.enter > fraction || (!hit.normalX && !hit.normalY)) continue
      if (hit.enter < fraction) {
        fraction = hit.enter
        blockedX = false
        blockedY = false
      }
      if (hit.normalX) {
        blockedX = true
        contactX = hit.normalX < 0 ? box.x : box.maxX
      }
      if (hit.normalY) {
        blockedY = true
        contactY = hit.normalY < 0 ? box.y : box.maxY
      }
    }
    const next = {
      x: blockedX ? contactX : position.x + remaining.x * fraction,
      y: blockedY ? contactY : position.y + remaining.y * fraction,
    }
    if (fraction > 0) {
      legs.push({ origin: position, delta: { x: next.x - position.x, y: next.y - position.y }, start, duration: duration * fraction })
    }
    position = next
    start += duration * fraction
    duration *= 1 - fraction
    remaining = {
      x: blockedX ? 0 : remaining.x * (1 - fraction),
      y: blockedY ? 0 : remaining.y * (1 - fraction),
    }
  }
  if (duration > 0) legs.push({ origin: position, delta: { x: 0, y: 0 }, start, duration })
  return { position, legs }
}
