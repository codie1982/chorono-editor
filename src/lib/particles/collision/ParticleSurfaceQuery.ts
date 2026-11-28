import { distToSegmentSq } from '@/lib/geometry/segmentDistance'
import { ringContains } from '@/lib/geometry/planar'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { spatialAdd as add, spatialSubtract as sub, spatialScale as scale, spatialDot as dot, spatialLength as length, spatialNormalize as normalize, spatialLerp as lerp } from '@/lib/geometry/math/spatialVector'
import type { ParticleVector } from '../inspection'
import type { ParticleColliderGeometry, ParticleColliderMotion, ParticleSurfaceSample } from './ParticleCollider'

/**
 * Read-only closest profile query, world SI units. 2D solids use the adapter's
 * active even-odd material boundaries, preserving holes; open contours are
 * two-sided surfaces. Reuses the authoritative segment and ring predicates.
 * No sampled render pixels, hull or visual bounds are used as collision geometry.
 */
export class ParticleSurfaceQuery {
  /** Evaluate a validated motion interval at a normalized time; no retained buffers. */
  sample(motion: ParticleColliderMotion, p: ParticleVector, fraction: number): ParticleSurfaceSample {
    const a = motion.start, b = motion.end
    if (a.kind !== b.kind) throw new Error('Particle collider topology/profile changed during a tick')
    if (a.kind === 'contours2d' && b.kind === 'contours2d') return this.contours(a, b, p, fraction)
    if (a.kind === 'sphere3d' && b.kind === 'sphere3d') {
      const center = lerp(a.center, b.center, fraction), radius = a.radius + (b.radius - a.radius) * fraction
      const delta = sub(p, center), size = length(delta), normal = size ? scale(delta, 1 / size) : [1, 0, 0] as const
      return { distance: size - radius, point: add(center, scale(normal, radius)), normal,
        displacement: add(sub(b.center, a.center), scale(normal, b.radius - a.radius)), featureId: 'sphere' }
    }
    if (a.kind === 'plane3d' && b.kind === 'plane3d') {
      if (length(sub(a.normal, b.normal)) > 1e-12) throw new Error('Rotating plane proxy is outside the translating reference profile')
      const center = lerp(a.center, b.center, fraction), distance = dot(sub(p, center), a.normal)
      return { distance, point: sub(p, scale(a.normal, distance)), normal: a.normal, displacement: sub(b.center, a.center), featureId: 'plane' }
    }
    if (a.kind === 'box3d' && b.kind === 'box3d') {
      if (a.axes.some((axis, i) => length(sub(axis, b.axes[i])) > 1e-12)) throw new Error('Rotating box proxy is outside the translating reference profile')
      const center = lerp(a.center, b.center, fraction), half = lerp(a.halfExtents, b.halfExtents, fraction)
      const delta = sub(p, center), local = a.axes.map(axis => dot(delta, axis)), q = local.map((v, i) => Math.abs(v) - half[i]!)
      const outside = q.some(v => v > 0)
      const nearest = local.map((v, i) => Math.max(-half[i]!, Math.min(half[i]!, v)))
      let axisIndex = q.indexOf(Math.max(...q))
      if (!outside) nearest[axisIndex] = (local[axisIndex] < 0 ? -1 : 1) * half[axisIndex]!
      let point: ParticleVector = center
      a.axes.forEach((axis, i) => { point = add(point, scale(axis, nearest[i])) })
      const normal = outside ? normalize(sub(p, point)) : scale(a.axes[axisIndex], local[axisIndex] < 0 ? -1 : 1)
      const distance = outside ? length(sub(p, point)) : q[axisIndex]
      let displacement: ParticleVector = sub(b.center, a.center)
      a.axes.forEach((axis, i) => { displacement = add(displacement, scale(axis, half[i] ? nearest[i] / half[i]! * (b.halfExtents[i] - a.halfExtents[i]) : 0)) })
      return { distance, point, normal, displacement, featureId: `box:${axisIndex}:${Math.sign(local[axisIndex])}` }
    }
    throw new Error('Particle collider dimension/profile mismatch')
  }

  /** A Lipschitz bound on surface displacement, excluding the particle's own travel. */
  displacementBound(motion: ParticleColliderMotion): number {
    const a = motion.start, b = motion.end
    if (a.kind === 'contours2d' && b.kind === 'contours2d') {
      if (a.contours.length !== b.contours.length) throw new Error('Particle collider topology changed')
      let max = 0
      a.contours.forEach((ring, i) => {
        if (ring.points.length !== b.contours[i].points.length || ring.closed !== b.contours[i].closed) throw new Error('Particle collider topology changed')
        ring.points.forEach((p, j) => { max = Math.max(max, Math.hypot(p.x - b.contours[i].points[j].x, p.y - b.contours[i].points[j].y)) })
      })
      return max
    }
    if (a.kind === 'sphere3d' && b.kind === 'sphere3d') return length(sub(b.center, a.center)) + Math.abs(b.radius - a.radius)
    if (a.kind === 'plane3d' && b.kind === 'plane3d') return length(sub(b.center, a.center))
    if (a.kind === 'box3d' && b.kind === 'box3d') return length(sub(b.center, a.center)) + length(sub(b.halfExtents, a.halfExtents))
    throw new Error('Particle collider profile changed')
  }

  /** Bounded segment search; at an exact surface tie the first stable feature wins. */
  private contours(a: Extract<ParticleColliderGeometry, { kind: 'contours2d' }>, b: Extract<ParticleColliderGeometry, { kind: 'contours2d' }>, p: ParticleVector, fraction: number): ParticleSurfaceSample {
    if (p.length !== 2) throw new Error('A planar collider requires an explicit plane projection')
    const point = { x: p[0], y: p[1] }, rings: Vec2[][] = a.contours.map((ring, i) => ring.points.map((v, j) => ({
      x: v.x + (b.contours[i].points[j].x - v.x) * fraction, y: v.y + (b.contours[i].points[j].y - v.y) * fraction,
    })))
    const inside = a.solid && rings.reduce((parity, ring, i) => a.contours[i].closed && ringContains(ring, point) ? !parity : parity, false)
    let nearest = Infinity, result: ParticleSurfaceSample | undefined
    rings.forEach((ring, ringIndex) => {
      const count = a.contours[ringIndex].closed ? ring.length : ring.length - 1
      for (let j = 0; j < count; j++) {
        const next = (j + 1) % ring.length, from = ring[j], to = ring[next], query = distToSegmentSq(point.x, point.y, from.x, from.y, to.x, to.y)
        if (query.dSq >= nearest) continue
        nearest = query.dSq
        const contact: ParticleVector = [from.x + query.t * (to.x - from.x), from.y + query.t * (to.y - from.y)]
        let normal: ParticleVector = sub(p, contact)
        if (!length(normal)) {
          normal = normalize([to.y - from.y, from.x - to.x])
          if (a.solid) {
            const probe = add(contact, scale(normal, 1e-8))
            const probeInside = rings.reduce((parity, r, i) => a.contours[i].closed && ringContains(r, { x: probe[0], y: probe[1] }) ? !parity : parity, false)
            if (probeInside) normal = scale(normal, -1)
          }
        } else normal = scale(normal, (inside ? -1 : 1) / length(normal))
        const displacement = (index: number): ParticleVector => [b.contours[ringIndex].points[index].x - a.contours[ringIndex].points[index].x,
          b.contours[ringIndex].points[index].y - a.contours[ringIndex].points[index].y]
        result = { distance: Math.sqrt(nearest) * (inside ? -1 : 1), point: contact, normal,
          displacement: lerp(displacement(j), displacement(next), query.t), featureId: `${ringIndex}:${j}` }
      }
    })
    if (!result) throw new Error('Particle collider has no valid boundary')
    return result
  }
}
