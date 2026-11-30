import { describe, expect, it } from 'vitest'
import { ParticleCollisionQuery } from './ParticleCollisionQuery'
import { ParticleSurfaceQuery } from './ParticleSurfaceQuery'
import type { ParticleColliderGeometry, ParticleColliderMotion } from './ParticleCollider'

/** Immutable motion fixture; this is a real line profile, not a visual AABB. */
function wall(start = 1, end = start): ParticleColliderMotion {
  const geometry = (x: number): ParticleColliderGeometry => ({ kind: 'contours2d', solid: false,
    contours: [{ closed: false, points: [{ x, y: -2 }, { x, y: 2 }] }] })
  return { id: 'wall', objectId: 'object', thicknessMeters: 0, start: geometry(start), end: geometry(end) }
}

describe('reference particle swept queries', () => {
  const query = new ParticleCollisionQuery()
  it('catches a fast particle across a zero-thickness wall with both endpoints outside', () => {
    const hit = query.first([0, 0], [20, 0], 0.1, 0, [wall()])!
    expect(hit.fraction).toBeCloseTo(0.045, 8)
    expect(hit.point).toEqual([1, 0])
    expect(hit.normal).toEqual([-1, 0])
  })
  it('includes kinematic collider motion and material-point displacement', () => {
    const hit = query.first([0, 0], [2, 0], 0.1, 0, [wall(1, 2)])!
    expect(hit.fraction).toBeCloseTo(0.9, 8)
    expect(hit.displacement).toEqual([1, 0])
    expect(hit.point[0]).toBeCloseTo(1.9, 8)
  })
  it('preserves holes in the actual solid profile', () => {
    const ring = (lo: number, hi: number) => ({ closed: true, points: [{ x: lo, y: lo }, { x: hi, y: lo }, { x: hi, y: hi }, { x: lo, y: hi }] })
    const geometry: ParticleColliderGeometry = { kind: 'contours2d', solid: true, contours: [ring(0, 3), ring(1, 2)] }
    const motion = { id: 'hole', objectId: 'object', thicknessMeters: 0, start: geometry, end: geometry }
    expect(query.first([1.5, 1.5], [1.5, 1.5], 0.1, 0, [motion])).toBeUndefined()
    const hit = query.first([1.5, 1.5], [2.5, 1.5], 0.1, 0, [motion])!
    expect(hit.fraction).toBeCloseTo(0.4, 8)
    expect(hit.normal).toEqual([-1, 0])
  })
  it('queries true 3D sphere, plane and oriented primitive box geometry', () => {
    const geometries: ParticleColliderGeometry[] = [
      { kind: 'sphere3d', center: [0, 0, 0], radius: 1 },
      { kind: 'plane3d', center: [-1, 0, 0], normal: [-1, 0, 0] },
      { kind: 'box3d', center: [0, 0, 0], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], halfExtents: [1, 1, 1] },
    ]
    for (const geometry of geometries) {
      const hit = query.first([-3, 0, 0], [3, 0, 0], 0.1, 0, [{ id: 'proxy', objectId: 'model', thicknessMeters: 0, start: geometry, end: geometry }])!
      expect(hit.fraction).toBeCloseTo(1.9 / 6, 8)
      expect(hit.normal).toEqual([-1, 0, 0])
    }
  })
  it('rejects temporal topology/rotation mismatches rather than silently falling back', () => {
    const w = wall()
    expect(() => query.first([0, 0], [2, 0], 0.1, 0, [{ ...w, end: { kind: 'contours2d', solid: false, contours: [] } }])).toThrow(/topology/)
    const surface = new ParticleSurfaceQuery()
    expect(() => surface.sample({ id: 'p', objectId: 'p', thicknessMeters: 0, start: { kind: 'plane3d', center: [0, 0, 0], normal: [1, 0, 0] }, end: { kind: 'plane3d', center: [0, 0, 0], normal: [0, 1, 0] } }, [2, 0, 0], 0.5)).toThrow(/Rotating/)
  })
})
