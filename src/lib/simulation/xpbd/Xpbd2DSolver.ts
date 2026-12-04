import { environmentAccelerationContains2D, type EnvironmentAcceleration2D } from '../SceneEnvironment2D'
import { XPBD_CONTACT_EPSILON_METERS, Xpbd2DColliderQueries } from './collisions'
import type { Xpbd2DDistance, Xpbd2DMetrics, Xpbd2DSettings } from './types'

const MAX_NODES = 16_384
const MAX_DISTANCES = 65_536
const MAX_COLLIDERS = 256
const MAX_FIELDS = 256
const MAX_ITERATIONS = 64
const MAX_POSITION_WORK = 12_000_000
const EPSILON = 1e-12

interface Distance extends Xpbd2DDistance {
  readonly normalX: number
  readonly normalY: number
}

/**
 * Deterministic CPU XPBD distance solver with double-precision state.
 *
 * Solver positions are +X right/+Y down in metres, velocities in metres per
 * second, weights in kg⁻¹, compliance in m/N. Input arrays are copied once.
 * Each substep uses one semi-implicit prediction, lambda reset, and sequential
 * distance/contact corrections in declared order. Extra distance edges can
 * give a Rope or Cloth a bend constraint using the same SI compliance.
 * Pins have zero inverse mass and do not respond to forces or collisions.
 * Gravity helpers replace the fallback world gravity as in Physics Scene.
 *
 * Instances own fixed-size Float64 buffers. No state is shared between
 * instances, and no scene, mesh, codec or rendering state belongs here.
 */
export class Xpbd2DSolver {
  private readonly rest: Float64Array
  private readonly inverseMasses: Float64Array
  private readonly distances: readonly Distance[]
  private readonly lambdas: Float64Array
  private readonly previous: Float64Array
  private readonly predicted: Float64Array
  private readonly velocities: Float64Array
  private readonly nextVelocities: Float64Array
  private readonly collisionOffsets: Float64Array
  private readonly iterations: number
  private readonly damping: number
  private readonly colliders: Xpbd2DColliderQueries
  private readonly fields: readonly EnvironmentAcceleration2D[]
  private readonly gravityX: number
  private readonly gravityY: number
  private metricsValue: Xpbd2DMetrics

  constructor(settings: Xpbd2DSettings) {
    assertSettings(settings)
    this.rest = Float64Array.from(settings.restPositionsMeters)
    this.inverseMasses = Float64Array.from(settings.inverseMasses)
    this.distances = settings.distances.map(distance => prepareDistance(distance, this.rest))
    this.lambdas = new Float64Array(this.distances.length)
    this.previous = this.rest.slice()
    this.predicted = new Float64Array(this.rest.length)
    this.velocities = new Float64Array(this.rest.length)
    this.nextVelocities = new Float64Array(this.rest.length)
    this.collisionOffsets = new Float64Array(this.rest.length)
    this.iterations = settings.iterations
    this.damping = settings.dampingPerSecond
    this.colliders = new Xpbd2DColliderQueries(settings.colliders ?? [], settings.collisionRadiusMeters)
    this.fields = (settings.accelerations ?? []).map(copyField)
    const useGravityField = this.fields.some(field => field.kind === 'gravity')
    this.gravityX = useGravityField ? 0 : settings.gravityMetersPerSecondSquared.x
    this.gravityY = useGravityField ? 0 : settings.gravityMetersPerSecondSquared.y
    const initial = settings.initialVelocityMetersPerSecond
    this.inverseMasses.forEach((weight, node) => {
      if (weight > 0 && initial) {
        this.velocities[2 * node] = initial.x
        this.velocities[2 * node + 1] = initial.y
      }
    })
    this.metricsValue = this.measure(this.previous)
  }

  /** Borrow packed [x,y] positions in metres, valid until the next successful
   * step. The same typed array is reused and consumers must never mutate it.
   * A caller that retains a sample owns its explicit copy. */
  get positions(): Float64Array { return this.previous }

  /** Last successful substep's detached, immutable diagnostic values. */
  get metrics(): Xpbd2DMetrics { return this.metricsValue }

  /** Advance one finite positive interval of seconds. Optional packed targets
   * have [NaN,NaN] for every node without a moving pin. A finite pair sets a
   * zero inverse mass node for this substep. Invalid inputs and numerical
   * failure leave the last completed step's state available. */
  step(seconds: number, kinematicTargets?: Float64Array): Xpbd2DMetrics {
    const inverseSquared = 1 / (seconds * seconds)
    if (!Number.isFinite(seconds) || seconds <= 0 || !Number.isFinite(inverseSquared) || inverseSquared <= 0) {
      throw new RangeError('XPBD step must be finite positive seconds.')
    }
    if (kinematicTargets !== undefined) this.assertKinematicTargets(kinematicTargets)
    this.predict(seconds, kinematicTargets)
    this.lambdas.fill(0)
    for (let iteration = 0; iteration < this.iterations; iteration++) {
      this.solveDistances(inverseSquared)
      this.projectContacts()
    }
    this.reconstructVelocities(seconds)
    const measured = this.measure(this.predicted)
    this.previous.set(this.predicted)
    this.velocities.set(this.nextVelocities)
    this.metricsValue = measured
    return measured
  }

  /** Validate the whole optional pin input before advancing any node. */
  private assertKinematicTargets(targets: Float64Array): void {
    if (targets.length !== this.rest.length) throw new RangeError('XPBD pin targets do not match the node count.')
    for (let node = 0; node < this.inverseMasses.length; node++) {
      const x = targets[node * 2], y = targets[node * 2 + 1]
      if (Number.isNaN(x) && Number.isNaN(y)) continue
      if (this.inverseMasses[node] || !Number.isFinite(x) || !Number.isFinite(y)) {
        throw new RangeError('XPBD pin targets require a finite pair and zero inverse mass.')
      }
    }
  }

  /** Predict using v+h*a before moving one step, swept against fixed bodies.
   * Normal contact correction is excluded from reconstructed velocity, so
   * extrusion of initial overlaps adds no energy. */
  private predict(seconds: number, targets?: Float64Array): void {
    this.collisionOffsets.fill(0)
    for (let node = 0; node < this.inverseMasses.length; node++) {
      const offset = 2 * node
      if (!this.inverseMasses[node]) {
        const pinned = targets && Number.isFinite(targets[offset])
        this.predicted[offset] = pinned ? targets[offset] : this.rest[offset]
        this.predicted[offset + 1] = pinned ? targets[offset + 1] : this.rest[offset + 1]
        continue
      }
      const x = this.previous[offset], y = this.previous[offset + 1]
      let ax = this.gravityX, ay = this.gravityY
      for (const field of this.fields) {
        if (!environmentAccelerationContains2D(field, x, y)) continue
        ax += field.acceleration.x
        ay += field.acceleration.y
      }
      const dx = (this.velocities[offset] + ax * seconds) * seconds
      const dy = (this.velocities[offset + 1] + ay * seconds) * seconds
      const swept = this.colliders.sweep(x, y, dx, dy)
      this.predicted[offset] = swept.x
      this.predicted[offset + 1] = swept.y
      this.collisionOffsets[offset] = swept.x - (x + dx)
      this.collisionOffsets[offset + 1] = swept.y - (y + dy)
    }
  }

  /** Handbook v1.1 pp. 34–35. For C=|xb-xa|-L the gradient norms are one.
   * The sign of an exactly collapsed edge uses its frozen rest direction.
   * Physically immovable constraints are measured rather than dividing by zero. */
  private solveDistances(inverseStepSquared: number): void {
    for (let index = 0; index < this.distances.length; index++) {
      const edge = this.distances[index]
      const a = edge.a * 2, b = edge.b * 2
      const wa = this.inverseMasses[edge.a], wb = this.inverseMasses[edge.b]
      if (!wa && !wb) continue
      const dx = this.predicted[b] - this.predicted[a], dy = this.predicted[b + 1] - this.predicted[a + 1]
      const length = Math.hypot(dx, dy)
      const nx = length > EPSILON ? dx / length : edge.normalX
      const ny = length > EPSILON ? dy / length : edge.normalY
      const softness = edge.complianceMetersPerNewton * inverseStepSquared
      if (!Number.isFinite(softness)) continue
      const change = -(length - edge.restLengthMeters + softness * this.lambdas[index]) / (wa + wb + softness)
      this.lambdas[index] += change
      this.predicted[a] -= wa * nx * change
      this.predicted[a + 1] -= wa * ny * change
      this.predicted[b] += wb * nx * change
      this.predicted[b + 1] += wb * ny * change
    }
  }

  /** Enforce one-way unilateral contacts in canonical obstacle order. */
  private projectContacts(): void {
    if (!this.colliders.count) return
    for (let node = 0; node < this.inverseMasses.length; node++) {
      if (!this.inverseMasses[node]) continue
      const offset = node * 2
      for (let collider = 0; collider < this.colliders.count; collider++) {
        const { gap, nx, ny } = this.colliders.at(collider, this.predicted[offset], this.predicted[offset + 1])
        if (gap >= 0) continue
        const dx = -gap * nx, dy = -gap * ny
        this.predicted[offset] += dx
        this.predicted[offset + 1] += dy
        this.collisionOffsets[offset] += dx
        this.collisionOffsets[offset + 1] += dy
      }
    }
  }

  /** Recover metre/second velocities, removing inward normal components with
   * zero restitution at active contacts. Exponential damping is per second. */
  private reconstructVelocities(seconds: number): void {
    const retain = Math.exp(-this.damping * seconds)
    for (let node = 0; node < this.inverseMasses.length; node++) {
      const i = node * 2
      const x = this.predicted[i], y = this.predicted[i + 1]
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('XPBD generated a non-finite position.')
      let vx = 0, vy = 0
      if (this.inverseMasses[node]) {
        vx = (x - this.previous[i] - this.collisionOffsets[i]) / seconds
        vy = (y - this.previous[i + 1] - this.collisionOffsets[i + 1]) / seconds
        for (let collider = 0; collider < this.colliders.count; collider++) {
          const { gap, nx, ny } = this.colliders.at(collider, x, y)
          const normalSpeed = vx * nx + vy * ny
          if (gap <= XPBD_CONTACT_EPSILON_METERS && normalSpeed < 0) {
            vx -= normalSpeed * nx
            vy -= normalSpeed * ny
          }
        }
      }
      this.nextVelocities[i] = vx * retain
      this.nextVelocities[i + 1] = vy * retain
      if (!Number.isFinite(this.nextVelocities[i]) || !Number.isFinite(this.nextVelocities[i + 1])) {
        throw new Error('XPBD generated a non-finite velocity.')
      }
    }
  }

  /** Evaluate solver-space distances and dynamic-node penetration at the
   * final pose. Overconstrained pins are explicit without moving either pin. */
  private measure(positions: Float64Array): Xpbd2DMetrics {
    let maxDistance = 0, maxRelative = 0, maxPenetration = 0, immovable = 0
    for (const edge of this.distances) {
      const a = 2 * edge.a, b = 2 * edge.b
      const length = Math.hypot(positions[b] - positions[a], positions[b + 1] - positions[a + 1])
      const error = Math.abs(length - edge.restLengthMeters)
      maxDistance = Math.max(maxDistance, error)
      maxRelative = Math.max(maxRelative, error / edge.restLengthMeters)
      if (!this.inverseMasses[edge.a] && !this.inverseMasses[edge.b] && error > XPBD_CONTACT_EPSILON_METERS) immovable++
    }
    if (this.colliders.count) {
      for (let node = 0; node < this.inverseMasses.length; node++) {
        if (!this.inverseMasses[node]) continue
        for (let collider = 0; collider < this.colliders.count; collider++) {
          const { gap } = this.colliders.at(collider, positions[node * 2], positions[node * 2 + 1])
          maxPenetration = Math.max(maxPenetration, -gap)
        }
      }
    }
    return Object.freeze({ maxDistanceErrorMeters: maxDistance, maxRelativeDistanceError: maxRelative,
      maxPenetrationMeters: maxPenetration, immovableConstraintCount: immovable })
  }
}

/** Validate sizes before allocating packed memory and bound the per-step
 * O(iterations × (edges + nodes × colliders)) projection work. */
function assertSettings(settings: Xpbd2DSettings): void {
  const { inverseMasses, restPositionsMeters, distances, iterations, dampingPerSecond, collisionRadiusMeters } = settings
  const colliders = settings.colliders?.length ?? 0, fields = settings.accelerations?.length ?? 0
  const count = inverseMasses.length
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_NODES || restPositionsMeters.length !== count * 2
    || distances.length > MAX_DISTANCES || colliders > MAX_COLLIDERS || fields > MAX_FIELDS
    || !Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS
    || (distances.length + count * colliders) * iterations > MAX_POSITION_WORK) {
    throw new RangeError('XPBD lattice or iteration count exceeds the solver budget.')
  }
  if (!Number.isFinite(dampingPerSecond) || dampingPerSecond < 0
    || !Number.isFinite(collisionRadiusMeters) || collisionRadiusMeters < 0) {
    throw new RangeError('XPBD damping and node radius must be finite and non-negative.')
  }
  for (let i = 0; i < count; i++) {
    if (!Number.isFinite(inverseMasses[i]) || inverseMasses[i] < 0
      || !Number.isFinite(restPositionsMeters[2 * i]) || !Number.isFinite(restPositionsMeters[2 * i + 1])) {
      throw new RangeError('XPBD node positions and inverse masses must be finite, with non-negative inverse mass.')
    }
  }
  const gravity = settings.gravityMetersPerSecondSquared
  const velocity = settings.initialVelocityMetersPerSecond ?? { x: 0, y: 0 }
  if (![gravity.x, gravity.y, velocity.x, velocity.y].every(Number.isFinite)) {
    throw new RangeError('XPBD gravity and initial velocity must be finite.')
  }
}

/** Validate a proper edge and own its stable rest direction for collapse. */
function prepareDistance(edge: Xpbd2DDistance, rest: Float64Array): Distance {
  const { a, b, restLengthMeters, complianceMetersPerNewton } = edge
  if (![a, b].every(index => Number.isSafeInteger(index) && index >= 0 && index < rest.length / 2) || a === b
    || !Number.isFinite(restLengthMeters) || restLengthMeters <= EPSILON
    || !Number.isFinite(complianceMetersPerNewton) || complianceMetersPerNewton < 0) {
    throw new RangeError('XPBD distance must bind two distinct nodes with positive length and non-negative compliance.')
  }
  const dx = rest[b * 2] - rest[a * 2], dy = rest[b * 2 + 1] - rest[a * 2 + 1]
  const length = Math.hypot(dx, dy)
  return { ...edge, normalX: length > EPSILON ? dx / length : 1, normalY: length > EPSILON ? dy / length : 0 }
}

/** Copy field values so a live helper edit cannot mutate prepared solver state. */
function copyField(field: EnvironmentAcceleration2D): EnvironmentAcceleration2D {
  if (field.kind !== 'gravity' && field.kind !== 'wind'
    || ![field.originMeters.x, field.originMeters.y, field.acceleration.x, field.acceleration.y].every(Number.isFinite)
    || (field.radiusMeters !== undefined && (!Number.isFinite(field.radiusMeters) || field.radiusMeters <= 0))) {
    throw new RangeError('XPBD acceleration field has invalid SI units or radius.')
  }
  return { ...field, originMeters: { ...field.originMeters }, acceleration: { ...field.acceleration } }
}
