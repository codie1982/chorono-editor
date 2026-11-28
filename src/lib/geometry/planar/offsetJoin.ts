import type { Vec2 } from '../CoordinateSystem'

/** Unit-tangent polyline join in any explicit 2D calculation basis. Positive
 * distance uses the clockwise normal (dy,-dx); caller defines axis orientation
 * and length units. Inner joins intersect offset lines; outer joins obey the
 * miter/round/bevel rule. Inputs have finite positions, unit tangents, nonzero
 * signed distance and positive tolerance/miter limit admitted by the owner.
 * Reversed cusps reject. Circular chord sagitta <=tolerance/4, max8192 parts.
 * Returns detached points and an explicit miter fallback count; no mutation.
 * SVG join construction: https://www.w3.org/TR/SVG/painting.html#StrokeLinejoinProperty */
export function planarOffsetJoin(p: Vec2, u: Vec2, v: Vec2, distance: number,
  settings: { join: 'miter' | 'round' | 'bevel'; miterLimit: number; tolerance: number }) {
  const a = { x: p.x + u.y * distance, y: p.y - u.x * distance }
  const b = { x: p.x + v.y * distance, y: p.y - v.x * distance }
  const cross = u.x * v.y - u.y * v.x, dot = u.x * v.x + u.y * v.y
  if (Math.abs(cross) < 1e-12) {
    if (dot <= 0) throw new Error('Cannot resolve a cusp or reversed tangent.')
    return { points: [a], bevelFallbacks: 0 }
  }
  const t = ((b.x - a.x) * v.y - (b.y - a.y) * v.x) / cross
  const intersection = { x: a.x + u.x * t, y: a.y + u.y * t }
  if (cross * distance < 0 || settings.join === 'miter' && Math.hypot(intersection.x - p.x, intersection.y - p.y) <= Math.abs(distance) * settings.miterLimit)
    return { points: [intersection], bevelFallbacks: 0 }
  if (settings.join !== 'round') return { points: [a, b], bevelFallbacks: settings.join === 'miter' ? 1 : 0 }
  const sweep = Math.atan2(cross, dot), angle = Math.atan2(a.y - p.y, a.x - p.x), radius = Math.abs(distance)
  const step = 2 * Math.acos(Math.max(-1, 1 - Math.min(settings.tolerance / 4, radius) / radius))
  const parts = Math.max(1, Math.ceil(Math.abs(sweep) / step))
  if (!Number.isFinite(parts) || parts > 8192) throw new Error('Round join exceeds the vertex budget.')
  return { points: Array.from({ length: parts + 1 }, (_, j) => ({ x: p.x + radius * Math.cos(angle + sweep * j / parts), y: p.y + radius * Math.sin(angle + sweep * j / parts) })), bevelFallbacks: 0 }
}
