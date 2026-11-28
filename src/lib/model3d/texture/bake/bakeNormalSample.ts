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
  const tangentNormal = new Vector3()
  if (!solveBakeNormal(projected, n, t, b, tangentNormal, new Vector3(), new Vector3(), new Vector3())) return false
  pixels[offset] = (tangentNormal.x * .5 + .5) * 255
  pixels[offset + 1] = (tangentNormal.y * .5 + .5) * 255
  pixels[offset + 2] = (tangentNormal.z * .5 + .5) * 255
  return true
}

/** Solve a normal in the interpolated, potentially nonorthogonal tangent
 * frame. Borrow all output/scratch vectors. Reject singular frames and
 * normals below the target surface. */
export function solveBakeNormal(projected: Vector3, n: Vector3, t: Vector3, b: Vector3,
  output: Vector3, yz: Vector3, zx: Vector3, xy: Vector3): boolean {
  yz.crossVectors(b, n)
  zx.crossVectors(n, t)
  xy.crossVectors(t, b)
  const det = t.dot(yz)
  if (!Number.isFinite(det) || Math.abs(det) < 1e-8 || projected.lengthSq() < 1e-8) return false
  output.set(projected.dot(yz), projected.dot(zx), projected.dot(xy)).divideScalar(det).normalize()
  return output.z > 0
}

/** Barycentric directions are normalized after interpolation. */
function interpolate(points: readonly BakePoint[], weights: Weights): Vector3 {
  const output = new Vector3(), point = new Vector3()
  for (let i = 0; i < 3; i++) output.addScaledVector(point.set(...points[i]), weights[i])
  return output.normalize()
}
