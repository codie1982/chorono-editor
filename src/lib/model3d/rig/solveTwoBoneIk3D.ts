import type { ModelVector as Vec3 } from '../content/types'

const subtract = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s })
const length = ({ x, y, z }: Vec3) => Math.hypot(x, y, z)
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z

/** Intersect the two reach spheres and use the pole to pick a point on their
 * intersection circle. Inputs and results share one right-handed, uniformly
 * scaled XYZ space. This does not mutate the inputs. Coincident targets use
 * the sampled upper link for direction. A collinear pole falls back to the
 * existing bend, then a deterministic axis. Nonfinite or collapsed links have
 * no solution. Joint rotation and nonuniform transform admission are separate. */
export function solveTwoBoneIk3D(root: Vec3, middle: Vec3, tip: Vec3, target: Vec3, pole: Vec3) {
  const first = subtract(middle, root), ray = subtract(target, root), poleOffset = subtract(pole, root)
  const a = length(first), b = length(subtract(tip, middle)), distance = length(ray)
  if (![a, b, distance, length(poleOffset)].every(Number.isFinite) || Math.min(a, b) < 1e-8) return undefined
  const epsilon = Math.max(a, b) * 1e-6
  const direction = distance === 0 ? unit(first, a) : unit(ray, distance)
  const d = Math.min(a + b, Math.max(Math.abs(a - b), distance))
  if (d === 0) {
    const poleLength = length(poleOffset)
    return { elbow: addScaled(root, poleLength > epsilon ? unit(poleOffset, poleLength) : direction, a), goal: root }
  }
  // Factoring a² − b² avoids cancellation for nearly equal folded links.
  const along = Math.max(-a, Math.min(a, ((a - b) * (a + b) + d * d) / (2 * d)))
  const project = (p: Vec3) => addScaled(p, direction, -dot(p, direction))
  let bend = project(poleOffset)
  if (length(bend) < epsilon) bend = project(first)
  if (length(bend) < epsilon) bend = project(Math.abs(direction.y) < .9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 })
  const circleCenter = addScaled(root, direction, along)
  return { elbow: addScaled(circleCenter, unit(bend, length(bend)), Math.sqrt(Math.max(0, a * a - along * along))),
    goal: addScaled(root, direction, d) }
}

/** Normalize a vector whose nonzero length has already been measured. */
function unit(v: Vec3, magnitude: number): Vec3 {
  return { x: v.x / magnitude, y: v.y / magnitude, z: v.z / magnitude }
}
