import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import type { UnitQuaternion } from '../../geometry/UnitQuaternion'
import type { LookAtAxis, ModelLookAtLink } from './modelLookAt'

/** A signed Cartesian axis. A reflected local scale reverses the visible axis. */
function axisVector(axis: LookAtAxis, node?: Object3D) {
  const component = axis[1].toLowerCase() as 'x' | 'y' | 'z'
  const result = new Vector3()
  result[component] = (axis[0] === '+' ? 1 : -1) * Math.sign(node?.scale[component] ?? 1)
  return result
}

/** Rotate the perpendicular reference onto the projected up about a unit
 * heading. Projections shorter than 1e-6 have no reliable roll at the pole. */
function alignRoll(rotation: Quaternion, heading: Vector3, reference: Vector3, up: Vector3) {
  const wanted = up.clone().projectOnPlane(heading)
  if (wanted.lengthSq() <= 1e-12 || reference.lengthSq() <= 1e-12) return
  const angle = Math.atan2(heading.dot(reference.clone().cross(wanted)), reference.dot(wanted))
  rotation.premultiply(new Quaternion().setFromAxisAngle(heading, angle)).normalize()
}

/** Clamp the final heading in the sampled pose's orthonormal basis, after
 * offset and interpolation. At a pole, yaw is undefined and defaults to zero.
 * Free roll uses the shortest arc. With a signed world up, transport its
 * projection between headings so the blended pose's relative roll survives
 * clipping. This retains an intentional offset and partial influence. */
function constrain(rotation: Quaternion, base: Quaternion, forward: Vector3, up: Vector3,
  limits: NonNullable<ModelLookAtLink['limits']>, worldUp?: Vector3) {
  const heading = forward.clone().applyQuaternion(rotation)
  const f = forward.clone().applyQuaternion(base), u = up.clone().applyQuaternion(base)
  const side = u.clone().cross(f)
  const x = heading.dot(side), z = heading.dot(f), radius = Math.hypot(x, z)
  const yaw = MathUtils.degToRad(limits.yaw), pitch = MathUtils.degToRad(limits.pitch)
  const h = radius < 1e-10 ? 0 : MathUtils.clamp(Math.atan2(x, z), -yaw, yaw)
  const v = MathUtils.clamp(Math.atan2(heading.dot(u), radius), -pitch, pitch)
  const bounded = f.multiplyScalar(Math.cos(h)).addScaledVector(side, Math.sin(h))
    .multiplyScalar(Math.cos(v)).addScaledVector(u, Math.sin(v)).normalize()
  if (heading.distanceToSquared(bounded) < 1e-24) return
  const swing = new Quaternion().setFromUnitVectors(heading, bounded)
  rotation.premultiply(swing).normalize()
  if (worldUp) alignRoll(rotation, bounded, worldUp.clone().projectOnPlane(heading).applyQuaternion(swing), worldUp)
}

/** Solve in source-parent space using the complete affine inverse. At the up
 * pole the sampled shortest arc determines twist. Capture returns aim⁻¹·base
 * without rotating this node. A coincident target (<1e-10 parent units) or a
 * singular frame leaves the sampled pose unchanged and cannot be captured. */
export function aimLookAt(node: Object3D, point: Vector3, link: ModelLookAtLink, capture: boolean): UnitQuaternion | undefined {
  const forward = axisVector(link.axis, node), weight = link.weight ?? 1
  if (!forward.lengthSq() || (!capture && weight === 0)) return
  const up = axisVector(link.axis[1] === 'Y' ? '+Z' : '+Y', node)
  const inverse = new Matrix4()
  if (node.parent) {
    node.parent.updateWorldMatrix(true, false)
    if (!node.parent.matrixWorld.determinant()) return
    inverse.copy(node.parent.matrixWorld).invert()
  }
  const direction = point.clone().applyMatrix4(inverse).sub(node.position)
  if (!Number.isFinite(direction.lengthSq()) || direction.lengthSq() < 1e-20) return
  direction.normalize()
  const base = node.quaternion
  const current = forward.clone().applyQuaternion(base).normalize()
  const desired = new Quaternion().setFromUnitVectors(current, direction).multiply(base).normalize()
  const worldUp = link.up && axisVector(link.up).transformDirection(inverse)
  if (worldUp && up.lengthSq()) alignRoll(desired, direction, up.clone().applyQuaternion(desired), worldUp)
  if (capture) {
    const { x, y, z, w } = desired.invert().multiply(base).normalize()
    return { kind: 'quaternion', x, y, z, w }
  }
  if (link.offset) {
    const { x, y, z, w } = link.offset
    desired.multiply(new Quaternion(x, y, z, w)).normalize()
  }
  desired.slerpQuaternions(base, desired.clone(), weight).normalize()
  if (link.limits && up.lengthSq()) constrain(desired, base, forward, up, link.limits, worldUp)
  node.quaternion.copy(desired)
  node.updateMatrix()
  node.updateWorldMatrix(false, true)
}
