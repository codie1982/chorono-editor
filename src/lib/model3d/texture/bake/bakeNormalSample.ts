import { Triangle, Vector3 } from 'three'
import type { BakePoint, BakeTargetTriangle, BakeTriangle } from './textureBakeSource'

type Weights = readonly [number, number, number]

export const NEUTRAL_BAKE_NORMAL = [128, 128, 255, 255] as const

/** Interpolate the same normalized corner frame used by the runtime shader.
 * Solve its inverse, rather than assuming a smoothly interpolated frame is
 * orthogonal. The hit normal is in the same world-space snapshot. Invalid
 * frames or back-facing normals retain the caller's neutral miss texel. */
export function encodeBakeNormal(target: BakeTargetTriangle, weights: Weights, high: BakeTriangle, point: Vector3,
  pixels: Uint8ClampedArray, offset: number): boolean {
  if (!target.tangents || !target.bitangents || !high.normals) return false
  const highWeights = Triangle.getBarycoord(point, new Vector3(...high.positions[0]),
    new Vector3(...high.positions[1]), new Vector3(...high.positions[2]), new Vector3())
  if (!highWeights) return false
  const n = interpolate(target.normals, weights)
  const t = interpolate(target.tangents, weights)
  const b = interpolate(target.bitangents, weights)
  const projected = interpolate(high.normals, [highWeights.x, highWeights.y, highWeights.z])
  const yz = new Vector3().crossVectors(b, n), zx = new Vector3().crossVectors(n, t), xy = new Vector3().crossVectors(t, b)
  const det = t.dot(yz)
  if (Math.abs(det) < 1e-8 || projected.lengthSq() < 1e-8) return false
  const tangentNormal = new Vector3(projected.dot(yz), projected.dot(zx), projected.dot(xy)).divideScalar(det).normalize()
  if (tangentNormal.z <= 0) return false
  pixels[offset] = (tangentNormal.x * .5 + .5) * 255
  pixels[offset + 1] = (tangentNormal.y * .5 + .5) * 255
  pixels[offset + 2] = (tangentNormal.z * .5 + .5) * 255
  return true
}

/** Barycentric directions are normalized after interpolation. */
function interpolate(points: readonly BakePoint[], weights: Weights): Vector3 {
  const output = new Vector3(), point = new Vector3()
  for (let i = 0; i < 3; i++) output.addScaledVector(point.set(...points[i]), weights[i])
  return output.normalize()
}
