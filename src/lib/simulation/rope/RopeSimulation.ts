import { createNumericTrackSampler } from '@/lib/evaluator'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { cancelledJobError } from '@/lib/resources/jobs'
import { SimulationClock } from '../SimulationClock'
import { XPBD_2D_SOLVER_VERSION, Xpbd2DSolver, type Xpbd2DDistance } from '../xpbd'
import type { PhysicsRopeBakeRecipe, RopePinMotion } from './PhysicsRopeBake'
import { ropeRestLengthPx } from './PhysicsRopeAuthoring'
import { writeRopeRibbon } from './RopeRibbon'

export const XPBD_ROPE_SOLVER_VERSION = 'rope-ribbon-v1/' + XPBD_2D_SOLVER_VERSION

export interface RopeSimulationResult {
  readonly positions: Float32Array
  readonly maxStretchErrorMeters: number
  readonly maxPenetrationMeters: number
  readonly peakImmobilizedConstraints: number
}

/** Advance the single shared XPBD state on the Physics Scene's integer clock.
 * Each ordinary bake sample writes both ribbon vertices of every point into
 * one Float32 buffer. All solver positions use scene metres and seconds;
 * output positions are fixed-topology source-local pixels. The optional
 * inline job signal stops the same solver at the next cooperative yield. */
export async function simulatePhysicsRope(recipe: PhysicsRopeBakeRecipe,
  context?: { signal: AbortSignal; onProgress: (fraction: number) => void }): Promise<RopeSimulationResult> {
  const { rope, world } = recipe
  const clock = new SimulationClock(world)
  const ppm = world.pixelsPerMeter
  const toWorld = new Matrix2D(...recipe.localToWorld)
  const [a, b, c, d, e, f] = recipe.worldToLocal
  const nodes = rope.segments + 1, width = rope.widthPx * recipe.scale
  const rest = new Float64Array(nodes * 2)
  const local = new Float64Array(rest.length)
  const inverseMasses = new Float64Array(nodes).fill(1 / rope.nodeMassKg)
  const targets = new Float64Array(rest.length).fill(NaN)
  if (rope.startPin.kind !== 'free') inverseMasses[0] = 0
  if (rope.endPin.kind !== 'free') inverseMasses[nodes - 1] = 0
  const restDx = rope.restEndPx.x - rope.restStartPx.x, restDy = rope.restEndPx.y - rope.restStartPx.y
  for (let node = 0; node < nodes; node++) {
    const u = node / rope.segments
    const p = toWorld.applyToPoint({ x: rope.restStartPx.x + restDx * u, y: rope.restStartPx.y + restDy * u })
    rest[2 * node] = p.x / ppm
    rest[2 * node + 1] = p.y / ppm
  }
  const start = endpointSampler(recipe.startMotion, ppm), end = endpointSampler(recipe.endMotion, ppm)
  start?.(world.startTimeMs, rest, 0)
  end?.(world.startTimeMs, rest, rest.length - 2)
  const length = ropeRestLengthPx(rope) * recipe.scale / ppm / rope.segments
  const distances = ropeDistances(rope.segments, length, rope.stretchCompliance, rope.bendCompliance)
  const solver = new Xpbd2DSolver({
    restPositionsMeters: rest, inverseMasses, distances, iterations: rope.iterations,
    dampingPerSecond: rope.dampingPerSecond, collisionRadiusMeters: width / (2 * ppm),
    initialVelocityMetersPerSecond: { x: rope.initialVelocityPxPerSecond.x / ppm, y: rope.initialVelocityPxPerSecond.y / ppm },
    colliders: recipe.colliders, accelerations: recipe.accelerations,
    gravityMetersPerSecondSquared: { x: world.gravityX, y: world.gravityY },
  })
  const positions = new Float32Array(clock.sampleCount * 4 * nodes)
  const stepSeconds = clock.stepDurationMs / 1000
  let maxStretchErrorMeters = 0, maxPenetrationMeters = 0, peakImmobilizedConstraints = 0
  const sample = (index: number) => {
    const solved = solver.positions
    for (let i = 0; i < solved.length; i += 2) {
      const x = solved[i] * ppm, y = solved[i + 1] * ppm
      local[i] = a * x + c * y + e
      local[i + 1] = b * x + d * y + f
    }
    writeRopeRibbon(local, rope.widthPx / 2, positions, index * 4 * nodes, restDx, restDy)
  }
  sample(0)
  for (let tick = 1; tick <= clock.totalTicks; tick++) {
    if (context?.signal.aborted) throw cancelledJobError()
    const timeMs = world.startTimeMs + clock.timeMsForTick(tick)
    start?.(timeMs, targets, 0)
    end?.(timeMs, targets, targets.length - 2)
    const metrics = solver.step(stepSeconds, start || end ? targets : undefined)
    maxPenetrationMeters = Math.max(maxPenetrationMeters, metrics.maxPenetrationMeters)
    peakImmobilizedConstraints = Math.max(peakImmobilizedConstraints, metrics.immovableConstraintCount)
    if (clock.isSampleTick(tick)) {
      sample(clock.sampleIndexForTick(tick))
      const solved = solver.positions
      for (let i = 2; i < solved.length; i += 2) {
        maxStretchErrorMeters = Math.max(maxStretchErrorMeters,
          Math.abs(Math.hypot(solved[i] - solved[i - 2], solved[i + 1] - solved[i - 1]) - length))
      }
    }
    if (context && tick % 128 === 0) {
      context.onProgress(tick / clock.totalTicks)
      await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
  }
  return { positions, maxStretchErrorMeters, maxPenetrationMeters, peakImmobilizedConstraints }
}

/** Near-neighbor distance is stretch. The neighbour-two chord supplies
 * planar bend stiffness with the same compliance units, m/N. */
function ropeDistances(segments: number, length: number, stretch: number, bend: number): Xpbd2DDistance[] {
  const distances: Xpbd2DDistance[] = []
  for (let i = 0; i < segments; i++) distances.push({ a: i, b: i + 1, restLengthMeters: length, complianceMetersPerNewton: stretch })
  for (let i = 0; i < segments - 1; i++) distances.push({ a: i, b: i + 2, restLengthMeters: 2 * length, complianceMetersPerNewton: bend })
  return distances
}

/** Borrow the editor numeric interpolation for plain X/Y anchor tracks. */
function endpointSampler(pin: RopePinMotion | undefined, ppm: number) {
  if (!pin) return undefined
  const tracks = new Map(pin.motion.tracks.map(track => [track.target, createNumericTrackSampler(track)]))
  const x = tracks.get(`layers.${pin.layerId}.transform.x`), y = tracks.get(`layers.${pin.layerId}.transform.y`)
  return (timeMs: number, output: Float64Array, offset: number) => {
    output[offset] = ((x?.(timeMs) ?? pin.motion.x) + pin.anchorPx.x) / ppm
    output[offset + 1] = ((y?.(timeMs) ?? pin.motion.y) + pin.anchorPx.y) / ppm
  }
}
