import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import type { ModelVector } from '../content/types'

export const modelTransformSpaces = { local: 'Local', scene: 'Scene', view: 'View' } as const
export type ModelTransformSpace = keyof typeof modelTransformSpaces
export const modelAxes = ['x', 'y', 'z'] as const
export type ModelAxis = typeof modelAxes[number]
export type ModelAxisBasis = Record<ModelAxis, ModelVector>
export const modelSceneBasis: ModelAxisBasis = {
  x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 },
}

/** Combine independent handle deltas in their frozen authored-coordinate basis. */
export function modelGizmoOffset(offsets: Partial<Record<ModelAxis, number>>, basis = modelSceneBasis): ModelVector {
  const offset = { x: 0, y: 0, z: 0 }
  for (const axis of modelAxes) {
    const delta = offsets[axis] ?? 0
    for (const component of modelAxes) offset[component] += basis[axis][component] * delta
  }
  return offset
}

/** Apply a parent-space rotation to an XYZ Euler pose without introducing a
 * discontinuity at 180 degrees. Compare both Euler branches to the original
 * pose and keep the nearest equivalent source angles. */
export function orientModelRotation(rotation: ModelVector, direction: ModelVector, degrees: number): ModelVector {
  const e = new Euler(MathUtils.degToRad(rotation.x), MathUtils.degToRad(rotation.y), MathUtils.degToRad(rotation.z), 'XYZ')
  const axis = new Vector3(direction.x, direction.y, direction.z).normalize()
  const result = new Quaternion().setFromEuler(e).premultiply(new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(degrees)))
  e.setFromQuaternion(result, 'XYZ')
  const x = MathUtils.radToDeg(e.x), y = MathUtils.radToDeg(e.y), z = MathUtils.radToDeg(e.z)
  const near = (candidate: ModelVector) => {
    const result = { ...candidate }
    for (const axis of modelAxes) result[axis] += 360 * Math.round((rotation[axis] - candidate[axis]) / 360)
    return result
  }
  const first = near({ x, y, z }), alternate = near({ x: x + 180, y: 180 - y, z: z + 180 })
  const distance = (value: ModelVector) => modelAxes.reduce((sum, axis) => sum + (rotation[axis] - value[axis]) ** 2, 0)
  return distance(first) <= distance(alternate) ? first : alternate
}
