import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { EnvironmentAcceleration2D } from '../SceneEnvironment2D'

/** Fixed order of XPBD distance corrections and contact policy. */
export const XPBD_2D_SOLVER_VERSION = 'xpbd-point-2d-v1'

/** An SI distance constraint. An additional neighbor chord can model bending. */
export interface Xpbd2DDistance {
  readonly a: number
  readonly b: number
  readonly restLengthMeters: number
  readonly complianceMetersPerNewton: number
}

/** A one-way obstacle fixed in the solver's +Y-down metre space. */
export type Xpbd2DCollider =
  | { readonly kind: 'box'; readonly centerMeters: Vec2; readonly halfExtentMeters: Vec2; readonly angleRadians: number }
  | { readonly kind: 'circle'; readonly centerMeters: Vec2; readonly radiusMeters: number }

export interface Xpbd2DSettings {
  readonly restPositionsMeters: ArrayLike<number>
  readonly inverseMasses: ArrayLike<number>
  readonly distances: readonly Xpbd2DDistance[]
  readonly iterations: number
  readonly dampingPerSecond: number
  readonly collisionRadiusMeters: number
  readonly initialVelocityMetersPerSecond?: Vec2
  readonly colliders?: readonly Xpbd2DCollider[]
  readonly gravityMetersPerSecondSquared: Vec2
  readonly accelerations?: readonly EnvironmentAcceleration2D[]
}

/** Current residuals after position/contact projection, before any bake conversion. */
export interface Xpbd2DMetrics {
  readonly maxDistanceErrorMeters: number
  readonly maxRelativeDistanceError: number
  readonly maxPenetrationMeters: number
  /** Unsatisfied distance constraints with two zero inverse mass nodes. */
  readonly immovableConstraintCount: number
}
