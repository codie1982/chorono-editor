import { createNumericTrackSampler } from '@/lib/evaluator'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { cancelledJobError } from '@/lib/resources/jobs'
import { SimulationClock } from '../SimulationClock'
import { XPBD_2D_SOLVER_VERSION, Xpbd2DSolver, type Xpbd2DDistance } from '../xpbd'
import { CLOTH_MAX_NODES, compileClothTopology } from './ClothTopology'
import type { PhysicsClothBakeRecipe } from './PhysicsClothBake'

export const XPBD_CLOTH_SOLVER_VERSION = 'cloth-sheet-v1/' + XPBD_2D_SOLVER_VERSION
const MAX_CLOTH_OUTPUT_BYTES = 64 * 1024 ** 2
const MAX_CLOTH_STEP_WORK = 64_000_000
const YIELD_INTERVAL_TICKS = 64

/** Detached numerical subset of the compiled document recipe. */
export type ClothSimulationInput = Pick<PhysicsClothBakeRecipe,
  'geometry' | 'meshSource' | 'cloth' | 'pinVertexIds' | 'pinMotion' | 'world' | 'localToWorld' | 'worldToLocal'
    | 'colliders' | 'accelerations' | 'scale'>

export interface ClothSimulationResult {
  readonly positions: Float32Array
  readonly maxStretchErrorMeters: number
  readonly maxShearErrorMeters: number
  readonly maxBendErrorMeters: number
  readonly maxPenetrationMeters: number
  readonly peakImmobilizedConstraints: number
  readonly peakInvertedTriangleCount: number
}

interface Context {
  readonly signal: AbortSignal
  readonly onProgress: (fraction: number) => void
}

/**
 * Sample a planar Mesh2D cloth using the shared fixed-step XPBD solver.
 *
 * Input geometry remains source-local pixels and retains its UVs, winding and
 * indices. The physical rest positions are captured once in composition metres.
 * Every sample converts the same indices back to source-local pixels. No
 * topology, UV buffer, scene field, GPU resource or pose cache is mutated.
 * Internal Float64 state is owned by this job, the returned Float32 clip
 * belongs to its caller. Detached pending work cooperatively yields and cancels.
 */
export async function simulatePhysicsCloth(recipe: ClothSimulationInput, context?: Context): Promise<ClothSimulationResult> {
  if (context?.signal.aborted) throw cancelledJobError()
  const { geometry, cloth, world } = recipe
  const clock = new SimulationClock(world)
  const { pixelsPerMeter: ppm } = world
  const valueCount = clock.sampleCount * geometry.positions.length
  const nodeCount = geometry.topology.vertexIds.length
  if (nodeCount > CLOTH_MAX_NODES || !Number.isSafeInteger(valueCount) || valueCount < 1
    || valueCount * Float32Array.BYTES_PER_ELEMENT > MAX_CLOTH_OUTPUT_BYTES) {
    throw new RangeError('Cloth bake exceeds the fixed-topology sample budget.')
  }
  const rest = captureRest(recipe)
  const topology = compileClothTopology({ geometry, meshSource: recipe.meshSource, restPositionsMeters: rest, cloth,
    pinVertexIds: recipe.pinVertexIds })
  const distances = [...topology.stretch, ...topology.shear, ...topology.bend]
  if (clock.totalTicks * cloth.iterations * (distances.length + nodeCount * recipe.colliders.length) > MAX_CLOTH_STEP_WORK) {
    throw new RangeError('Cloth solver budget exceeded. Reduce the range, mesh detail, collider count, or iterations.')
  }
  const solver = new Xpbd2DSolver({
    restPositionsMeters: rest, inverseMasses: topology.inverseMasses, distances, iterations: cloth.iterations,
    dampingPerSecond: cloth.dampingPerSecond, collisionRadiusMeters: cloth.collisionRadiusPx * recipe.scale / ppm,
    colliders: recipe.colliders, accelerations: recipe.accelerations,
    gravityMetersPerSecondSquared: { x: world.gravityX, y: world.gravityY },
  })
  const pinnedTargets = bindPinMotion(recipe, rest, topology.pinIndices)
  const positions = new Float32Array(valueCount)
  positions.set(geometry.positions)
  let maxStretchErrorMeters = 0, maxShearErrorMeters = 0, maxBendErrorMeters = 0
  let maxPenetrationMeters = solver.metrics.maxPenetrationMeters
  let peakImmobilizedConstraints = 0, peakInvertedTriangleCount = 0
  const [a, b, c, d, e, f] = recipe.worldToLocal
  for (let tick = 1; tick <= clock.totalTicks; tick++) {
    if (context?.signal.aborted) throw cancelledJobError()
    const then = world.startTimeMs + clock.timeMsForTick(tick)
    const metrics = solver.step(clock.stepDurationMs / 1000, pinnedTargets?.(then))
    maxPenetrationMeters = Math.max(maxPenetrationMeters, metrics.maxPenetrationMeters)
    peakImmobilizedConstraints = Math.max(peakImmobilizedConstraints, metrics.immovableConstraintCount)
    if (clock.isSampleTick(tick)) {
      const solved = solver.positions
      const offset = clock.sampleIndexForTick(tick) * solved.length
      for (let i = 0; i < solved.length; i += 2) {
        const x = solved[i] * ppm, y = solved[i + 1] * ppm
        positions[offset + i] = a * x + c * y + e
        positions[offset + i + 1] = b * x + d * y + f
      }
      maxStretchErrorMeters = Math.max(maxStretchErrorMeters, maxResidual(solved, topology.stretch))
      maxShearErrorMeters = Math.max(maxShearErrorMeters, maxResidual(solved, topology.shear))
      maxBendErrorMeters = Math.max(maxBendErrorMeters, maxResidual(solved, topology.bend))
      peakInvertedTriangleCount = Math.max(peakInvertedTriangleCount, invertedFaces(solved, geometry.topology.triangleIndices))
    }
    if (context && tick % YIELD_INTERVAL_TICKS === 0 && tick < clock.totalTicks) {
      context.onProgress(tick / clock.totalTicks)
      await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
  }
  if (context?.signal.aborted) throw cancelledJobError()
  context?.onProgress(1)
  return { positions, maxStretchErrorMeters, maxShearErrorMeters, maxBendErrorMeters, maxPenetrationMeters,
    peakImmobilizedConstraints, peakInvertedTriangleCount }
}

/** Snapshot world positions in SI metres using the captured static frame. */
function captureRest(recipe: ClothSimulationInput): Float64Array {
  const ppm = recipe.world.pixelsPerMeter, source = recipe.geometry.positions
  const rest = new Float64Array(source.length)
  const toWorld = new Matrix2D(...recipe.localToWorld)
  for (let i = 0; i < source.length; i += 2) {
    const position = toWorld.applyToPoint({ x: source[i], y: source[i + 1] })
    rest[i] = position.x / ppm
    rest[i + 1] = position.y / ppm
  }
  return rest
}

/** Translate each pin by the attached actor anchor's delta since bake start.
 * Absolute actor position and keyed rotation do not collapse the pin pattern. */
function bindPinMotion(recipe: ClothSimulationInput, rest: Float64Array, pins: readonly number[]) {
  if (!recipe.pinMotion || !pins.length) return undefined
  const { layerId, anchorPx, motion } = recipe.pinMotion
  const tracks = new Map(motion.tracks.map(track => [track.target, createNumericTrackSampler(track)]))
  const x = tracks.get(`layers.${layerId}.transform.x`), y = tracks.get(`layers.${layerId}.transform.y`)
  const anchorX = (timeMs: number) => (x?.(timeMs) ?? motion.x) + anchorPx.x
  const anchorY = (timeMs: number) => (y?.(timeMs) ?? motion.y) + anchorPx.y
  const originX = anchorX(recipe.world.startTimeMs), originY = anchorY(recipe.world.startTimeMs)
  const targets = new Float64Array(rest.length).fill(NaN)
  return (timeMs: number) => {
    const dx = (anchorX(timeMs) - originX) / recipe.world.pixelsPerMeter
    const dy = (anchorY(timeMs) - originY) / recipe.world.pixelsPerMeter
    for (const index of pins) {
      targets[index * 2] = rest[index * 2] + dx
      targets[index * 2 + 1] = rest[index * 2 + 1] + dy
    }
    return targets
  }
}

/** Peak actual error across a sampled distance family, measured in metres. */
function maxResidual(positions: Float64Array, distances: readonly Xpbd2DDistance[]): number {
  let error = 0
  for (const edge of distances) {
    const a = edge.a * 2, b = edge.b * 2
    const length = Math.hypot(positions[b] - positions[a], positions[b + 1] - positions[a + 1])
    error = Math.max(error, Math.abs(length - edge.restLengthMeters))
  }
  return error
}

/** Report triangles that reach zero or reverse in the planar solver output.
 * Their original topology remains immutable and this represents no 3D fold. */
function invertedFaces(positions: Float64Array, triangles: readonly number[]): number {
  let count = 0
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i] * 2, b = triangles[i + 1] * 2, c = triangles[i + 2] * 2
    const areaTwice = (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1])
      - (positions[b + 1] - positions[a + 1]) * (positions[c] - positions[a])
    if (areaTwice <= 0) count++
  }
  return count
}
