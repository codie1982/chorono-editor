import type { ParticleGraphTopology } from '../graph'
import type { ParticleVector } from '../inspection'

/** Explicit scene-object collider binding; render visibility is unrelated to physics activity. */
export interface ParticleColliderBinding {
  readonly id: string
  readonly objectId: string
  readonly enabled: boolean
  readonly profile: 'solid2d' | 'outline2d' | 'plane3d' | 'sphere3d' | 'box3d'
  readonly thicknessMeters: number
  /** Explicit local primitive proxy in metres, transformed by its object adapter. */
  readonly primitive?: { readonly center: readonly [number, number, number]; readonly normal: readonly [number, number, number]; readonly halfExtents: readonly [number, number, number]; readonly radius: number }
}

/**
 * Node parameters are plain typed values, not executable code. The authoritative
 * per-kind schema/defaults restrict which keys each node may store. Coordinates,
 * velocities and accelerations use SI; emitter positions are local until adapted.
 */
export interface ParticleNodeParameters {
  readonly rate?: number; readonly count?: number; readonly timeSeconds?: number
  readonly shape?: 'point' | 'rectangle' | 'circle' | 'path' | 'box' | 'sphere'
  readonly position?: ParticleVector; readonly extent?: ParticleVector; readonly radius?: number
  readonly sourceLayerId?: string; readonly boundary?: 'outline' | 'fill'
  readonly velocity?: ParticleVector; readonly velocityJitter?: ParticleVector
  readonly acceleration?: ParticleVector; readonly lifetimeSeconds?: number; readonly radiusMeters?: number
  readonly group?: string; readonly value?: number | ParticleVector
  readonly broadcast?: boolean; readonly operation?: 'replace' | 'add'
  readonly drag?: number; readonly operator?: 'lt' | 'lte' | 'gt' | 'gte' | 'eq'
  readonly threshold?: number; readonly component?: 'x' | 'y' | 'z' | 'magnitude'
  readonly fieldCombine?: 'sum' | 'force-then-drag'; readonly colliderIds?: readonly string[]
  readonly response?: 'bounce' | 'slide' | 'kill'; readonly restitution?: number; readonly friction?: number
  readonly skinMeters?: number; readonly maxContacts?: number
  readonly eventTypes?: readonly ('birth' | 'hit' | 'contact-begin' | 'contact-end' | 'death')[]
  readonly maxDepth?: number; readonly cooldownTicks?: number
  readonly curveDurationSeconds?: number; readonly stops?: readonly { readonly t: number; readonly value: number }[]
  readonly limit?: number
}

/** Editable graph asset; instances reference its ID, separately from running state and capture. */
export interface ParticleGraphAsset {
  readonly version: 1
  readonly id: string
  readonly topology: ParticleGraphTopology
  readonly parameters: Readonly<Record<string, ParticleNodeParameters>>
  readonly positions: Readonly<Record<string, { readonly x: number; readonly y: number }>>
}

/**
 * Versioned bounded CPU reference source. Embedded assets remain portable; a
 * layer copy owns its own asset copy, and live layer instances resolve the
 * master's asset through the existing instance resolver. Runtime identity also
 * includes the resolved layer occurrence, so two instances cannot share state.
 */
export interface ParticleSimulationSource {
  readonly version: 1
  readonly profile: 'cpu-reference-v1'
  readonly asset: ParticleGraphAsset
  readonly instance: { readonly id: string; readonly assetId: string; readonly seed: number; readonly generation: number }
  readonly settings: {
    readonly stepHz: number; readonly durationSeconds: number; readonly metersPerPixel: number
    readonly maxParticles: number; readonly maxEventsPerTick: number
  }
  readonly colliders: readonly ParticleColliderBinding[]
}
