import { segmentPairDistanceSq } from '@/lib/geometry/segmentDistance'
import { spatialDot as dot, spatialSubtract as sub, spatialLerp as lerp, spatialLength as length, spatialAdd as add, spatialScale as scale } from '@/lib/geometry/math/spatialVector'
import type { ParticleVector } from '../inspection'
import type { ParticleColliderMotion } from './ParticleCollider'

/**
 * Proven miss tests for prepared translating profiles. This is a narrow-phase
 * distance/separating-plane proof, not an AABB substitute. Used only after an
 * outside start sample; unresolved/rotating/deforming cases keep the bounded
 * conservative sweep. Existing 1e-9 m query accuracy is preserved, not relaxed.
 */
export function particleSweepSeparated(motion: ParticleColliderMotion, from: ParticleVector, to: ParticleVector, radius: number, start: number, end: number): boolean {
  const a = motion.start, b = motion.end, tolerance = 1e-9
  if (a.kind === 'contours2d' && b.kind === 'contours2d' && from.length === 2 && to.length === 2) {
    const first = a.contours[0].points[0], last = b.contours[0].points[0], dx = last.x - first.x, dy = last.y - first.y
    if (a.contours.some((ring, i) => ring.points.some((p, j) => b.contours[i].points[j].x - p.x !== dx || b.contours[i].points[j].y - p.y !== dy))) return false
    const p = { x: from[0] - dx * start, y: from[1] - dy * start }, q = { x: to[0] - dx * end, y: to[1] - dy * end }
    const threshold = (radius + tolerance) ** 2
    return a.contours.every(ring => {
      for (let i = 0; i < (ring.closed ? ring.points.length : ring.points.length - 1); i++) {
        if (segmentPairDistanceSq(p, q, ring.points[i], ring.points[(i + 1) % ring.points.length]) <= threshold) return false
      }
      return true
    })
  }
  if (a.kind === 'sphere3d' && b.kind === 'sphere3d' && a.radius === b.radius) {
    const p = sub(from, lerp(a.center, b.center, start)), q = sub(to, lerp(a.center, b.center, end)), travel = sub(q, p)
    const square = dot(travel, travel), parameter = square ? Math.max(0, Math.min(1, -dot(p, travel) / square)) : 0
    return length(add(p, scale(travel, parameter))) > a.radius + radius + tolerance
  }
  if (a.kind === 'plane3d' && b.kind === 'plane3d' && a.normal.every((v, i) => v === b.normal[i])) {
    return Math.min(dot(sub(from, lerp(a.center, b.center, start)), a.normal), dot(sub(to, lerp(a.center, b.center, end)), a.normal)) > radius + tolerance
  }
  if (a.kind === 'box3d' && b.kind === 'box3d' && a.axes.every((axis, i) => axis.every((v, j) => v === b.axes[i][j])) && a.halfExtents.every((v, i) => v === b.halfExtents[i])) {
    const p = sub(from, lerp(a.center, b.center, start)), q = sub(to, lerp(a.center, b.center, end))
    return a.axes.some((axis, i) => {
      const x = dot(p, axis), y = dot(q, axis), boundary = a.halfExtents[i] + radius + tolerance
      return Math.min(x, y) > boundary || Math.max(x, y) < -boundary
    })
  }
  return false
}
