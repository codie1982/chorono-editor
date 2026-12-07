import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { Vec2 } from '@/lib/types'
import type { ParticleLocalGeometry } from './ParticleLayerGeometry'

/** Pick one material edge using lengths in the evaluated world affine basis.
 * Capture its interpolation coefficient once. Degenerate edges contribute no
 * arc length. Neither output mode samples a bounding rectangle. */
export function bindParticleOutline(geometry: ParticleLocalGeometry, matrix: Matrix2D, u: number) {
  const edges: { ring: number; edge: number; length: number }[] = []
  let total = 0
  geometry.contours.forEach((ring, ringIndex) => {
    const count = ring.closed ? ring.points.length : ring.points.length - 1
    for (let edge = 0; edge < count; edge++) {
      const a = ring.points[edge], b = ring.points[(edge + 1) % ring.points.length]
      const delta = matrix.applyToVector({ x: b.x - a.x, y: b.y - a.y }), length = Math.hypot(delta.x, delta.y)
      if (length <= 0) continue
      edges.push({ ring: ringIndex, edge, length }); total += length
    }
  })
  if (!total) throw new Error('Particle source has zero outline length')
  let distance = u * total
  const chosen = edges.find(({ length }) => { if (distance < length) return true; distance -= length; return false }) ?? edges[edges.length - 1]
  const t = Math.min(1, distance / chosen.length), ring = geometry.contours[chosen.ring]
  const contourCount = geometry.contours.length, pointCount = ring.points.length, closed = ring.closed
  const outlineIdentity = geometry.outlineIdentity
  const indices = geometry.meshRingIndices?.[chosen.ring]
  const topologyHash = geometry.mesh?.topology.topologyHash
  const from = indices?.[chosen.edge], to = indices?.[(chosen.edge + 1) % indices.length]
  const interpolate = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const evaluate = (next: ParticleLocalGeometry): Vec2 => {
    if (from !== undefined && to !== undefined) {
      if (!next.mesh || next.mesh.topology.topologyHash !== topologyHash) throw new Error('Particle emission outline topology changed')
      const points = next.mesh.positions
      return interpolate({ x: points[from * 2], y: points[from * 2 + 1] }, { x: points[to * 2], y: points[to * 2 + 1] })
    }
    const target = next.contours[chosen.ring]
    if (!target || next.outlineIdentity !== outlineIdentity || target.closed !== closed || target.points.length !== pointCount ||
      next.contours.length !== contourCount) throw new Error('Particle emission outline topology changed')
    return interpolate(target.points[chosen.edge], target.points[(chosen.edge + 1) % target.points.length])
  }
  return { local: evaluate(geometry), evaluate }
}
