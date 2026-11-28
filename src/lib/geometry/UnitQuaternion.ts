import { Euler } from 'three/src/math/Euler.js'
import { degToRad } from 'three/src/math/MathUtils.js'
import { Quaternion } from 'three/src/math/Quaternion.js'

/** Serializable local rotation. Components describe a unit quaternion in xyzw
 * order. It has no Euler winding, coordinate origin or runtime ownership. */
export interface UnitQuaternion {
  readonly kind: 'quaternion'
  readonly x: number
  readonly y: number
  readonly z: number
  readonly w: number
}

export const IDENTITY_QUATERNION: UnitQuaternion = Object.freeze({ kind: 'quaternion', x: 0, y: 0, z: 0, w: 1 })

/** Accept only finite xyzw values within 1e-6 of unit length, with zero
 * rejected. Validation never alters incoming data or normalizes bad input. */
export function isUnitQuaternion(value: unknown): value is UnitQuaternion {
  if (!value || typeof value !== 'object') return false
  const q = value as Partial<UnitQuaternion>
  return q.kind === 'quaternion' && Object.keys(q).length === 5
    && typeof q.x === 'number' && typeof q.y === 'number' && typeof q.z === 'number' && typeof q.w === 'number'
    && Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) <= 1e-6
}

/** Interpolate unit rotations along the shortest arc, treating q and -q as
 * the same orientation. The eased fraction is bounded to the two endpoints.
 * The result is freshly owned and normalized, including near-parallel arcs. */
export function interpolateUnitQuaternion(from: UnitQuaternion, to: UnitQuaternion, fraction: number): UnitQuaternion {
  if (fraction <= 0) return from
  if (fraction >= 1) return to
  const q = new Quaternion(from.x, from.y, from.z, from.w).normalize()
    .slerp(new Quaternion(to.x, to.y, to.z, to.w).normalize(), fraction).normalize()
  return { kind: 'quaternion', x: q.x, y: q.y, z: q.z, w: q.w }
}

/** Convert an explicitly authored local XYZ offset in degrees into a unit
 * quaternion. Use only for new poses; stored Euler tracks retain winding. */
export function xyzDegreeRotation(rotation: { x: number; y: number; z: number }): UnitQuaternion {
  const q = new Quaternion().setFromEuler(new Euler(degToRad(rotation.x),
    degToRad(rotation.y), degToRad(rotation.z), 'XYZ'))
  return { kind: 'quaternion', x: q.x, y: q.y, z: q.z, w: q.w }
}

/** Compose two local offsets in order, yielding a fresh unit quaternion. */
export function multiplyUnitRotations(first: UnitQuaternion, then: UnitQuaternion): UnitQuaternion {
  const q = new Quaternion(first.x, first.y, first.z, first.w)
    .multiply(new Quaternion(then.x, then.y, then.z, then.w)).normalize()
  return { kind: 'quaternion', x: q.x, y: q.y, z: q.z, w: q.w }
}
