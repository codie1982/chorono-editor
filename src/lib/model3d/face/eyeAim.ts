import { MathUtils, Vector3, type Object3D } from 'three'
import type { ModelFaceSettings } from './modelFaceSource'

type Eyes = NonNullable<ModelFaceSettings['eyes']>

/** Resolve a single anchor in the sampled model before either eye rotates.
 * The offset is expressed in anchor-local asset units. */
export function eyeTarget(eyes: Eyes, nodeFor: (id: string) => Object3D | undefined) {
  const focus = eyes.focus
  if (!focus) return
  const {x,y,z} = focus.offset
  return nodeFor(focus.nodeId)?.localToWorld(new Vector3(x,y,z))
}

/** Solve R_H(h) R_V(v) F for a world point, with F = sign (H × V).
 * The projected components along V and H are -sign sin(h) cos(v) and
 * sign sin(v). Compute against the undeformed local basis. Return
 * normalized controls, saturating only at the authored limits. A singular
 * parent or coincident target keeps the manual pose instead of emitting NaN. */
export function eyeAim(bone: Object3D, eyes: Eyes, point: Vector3) {
  const local = bone.worldToLocal(point.clone())
  if (!eyes.focus || !Number.isFinite(local.lengthSq()) || local.lengthSq() < 1e-20) return
  const sign = eyes.focus.forward
  const h = new Vector3(), v = new Vector3()
  h[eyes.horizontal.axis] = v[eyes.vertical.axis] = 1
  const side = -sign * local.dot(v), up = sign * local.dot(h)
  const front = sign * local.dot(h.cross(v))
  const distance = Math.hypot(side, front)
  const yaw = distance ? MathUtils.radToDeg(Math.atan2(side || 0, front)) : 0
  const pitch = MathUtils.radToDeg(Math.atan2(up, distance))
  const normalized = (a: number, limit: number) => limit ? MathUtils.clamp(a / limit, -1, 1) : 0
  return {
    x: normalized(yaw, eyes.horizontal.degrees), y: normalized(pitch, eyes.vertical.degrees),
    limited: Math.abs(yaw) > Math.abs(eyes.horizontal.degrees) + 1e-8 ||
      Math.abs(pitch) > Math.abs(eyes.vertical.degrees) + 1e-8,
  }
}
