import type { Bounds } from './Bounds'
import type { Vec2 } from './CoordinateSystem'

/** Clip a linear displacement to an inclusive axis-aligned box. The returned
 * interval is in [0,1] of delta in the caller's coordinate space. Parallel
 * axes outside the box miss. Contact at a corner can name two entry normals;
 * a start inside the box has no entry normal. Touching is an interval of zero
 * length when the segment never crosses the boundary. All inputs are borrowed.
 */
export function segmentBoxInterval(origin: Vec2, delta: Vec2, box: Bounds) {
  let enter = 0
  let exit = 1
  let normalX = 0
  let normalY = 0
  if (delta.x === 0) {
    if (origin.x < box.x || origin.x > box.maxX) return undefined
  } else {
    const x1 = (box.x - origin.x) / delta.x
    const x2 = (box.maxX - origin.x) / delta.x
    const near = Math.min(x1, x2)
    if (near >= enter) {
      enter = near
      normalX = -Math.sign(delta.x)
    }
    exit = Math.min(x1 > x2 ? x1 : x2, exit)
  }
  if (delta.y === 0) {
    if (origin.y < box.y || origin.y > box.maxY) return undefined
  } else {
    const y1 = (box.y - origin.y) / delta.y
    const y2 = (box.maxY - origin.y) / delta.y
    const near = Math.min(y1, y2)
    if (near >= enter) {
      if (near > enter) normalX = 0
      enter = near
      normalY = -Math.sign(delta.y)
    }
    exit = Math.min(y1 > y2 ? y1 : y2, exit)
  }
  return enter <= exit ? { enter, exit, normalX, normalY } : undefined
}
