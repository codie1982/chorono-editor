import { Vector3 } from 'three'
import type { ScenePoint } from './modelSceneObjects'

export const MODEL_SCENE_COORDINATE_LIMIT = 1e6

/** Return the length of the position-to-target offset in world metres. */
export function modelAimDistance(origin: ScenePoint, target: ScenePoint): number {
  return Math.hypot(target.x - origin.x, target.y - origin.y, target.z - origin.z)
}

/** Resolve an absent aim to one metre along world −Z, or +Z at the lower
 * coordinate limit. The result is only a reference until a source owner applies it. */
export function defaultModelAim(origin: ScenePoint): ScenePoint {
  return { ...origin, z: origin.z > 1 - MODEL_SCENE_COORDINATE_LIMIT ? origin.z - 1 : origin.z + 1 }
}

/** Rotate an aim point around a fixed world-metre origin using a right-handed
 * world axis and a radian angle. Keep the aim distance, input values and
 * source position intact. A minimum source distance compensates for world
 * coordinate rounding at that boundary. A parallel aim or full turn is an identity. */
export function rotateModelAim(origin: ScenePoint, target: ScenePoint, axis: ScenePoint, radians: number, minimumDistance = 0): ScenePoint {
  const angle = radians % (2 * Math.PI)
  if (!angle || (!axis.x && !axis.y && !axis.z)) return target
  const spin = new Vector3(axis.x, axis.y, axis.z).normalize()
  const direction = new Vector3(target.x - origin.x, target.y - origin.y, target.z - origin.z)
  if (spin.clone().cross(direction).lengthSq() === 0) return target
  direction.applyAxisAngle(spin, angle)
  const worldTarget = (scale: number): ScenePoint => ({
    x: origin.x + direction.x * scale, y: origin.y + direction.y * scale, z: origin.z + direction.z * scale,
  })
  const rotated = worldTarget(1)
  const distance = modelAimDistance(origin, rotated)
  if (distance >= minimumDistance || distance === 0) return rotated
  const rounding = 8 * Number.EPSILON * Math.max(1, Math.abs(origin.x), Math.abs(origin.y), Math.abs(origin.z))
  return worldTarget((minimumDistance + rounding) / distance)
}
