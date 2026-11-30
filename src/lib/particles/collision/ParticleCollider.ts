import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { ParticleVector } from '../inspection'

export type ParticleColliderGeometry =
  | { readonly kind: 'contours2d'; readonly solid: boolean; readonly contours: readonly { readonly points: readonly Vec2[]; readonly closed: boolean }[] }
  | { readonly kind: 'sphere3d'; readonly center: readonly [number, number, number]; readonly radius: number }
  | { readonly kind: 'plane3d'; readonly center: readonly [number, number, number]; readonly normal: readonly [number, number, number] }
  | { readonly kind: 'box3d'; readonly center: readonly [number, number, number]; readonly axes: readonly (readonly [number, number, number])[]; readonly halfExtents: readonly [number, number, number] }

/**
 * One immutable kinematic interval in world metres. 2D vertices interpolate
 * linearly; sphere/box size and centre may vary linearly. Plane/box rotation
 * inside an interval is an explicit unsupported capability, not a guessed AABB.
 * Scene adapters subdivide curved motion and own geometry/topology validation.
 */
export interface ParticleColliderMotion {
  readonly id: string
  readonly objectId: string
  readonly start: ParticleColliderGeometry
  readonly end: ParticleColliderGeometry
  readonly thicknessMeters: number
}

/** Closest actual profile surface and material-point displacement over the interval. */
export interface ParticleSurfaceSample {
  readonly distance: number
  readonly point: ParticleVector
  readonly normal: ParticleVector
  readonly displacement: ParticleVector
  readonly featureId: string
}

/** A swept first contact with time normalized to the caller's interval. */
export interface ParticleSweepHit extends ParticleSurfaceSample {
  readonly fraction: number
  readonly collider: ParticleColliderMotion
}
