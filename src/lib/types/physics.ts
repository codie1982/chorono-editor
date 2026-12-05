import type { SimulationCacheHeader } from '@/lib/simulation/SimulationCacheHeader'
import type { EnvironmentAcceleration2D } from '@/lib/simulation/SceneEnvironment2D'
import type { Track } from './core'
import type {
  AnyFractureGeneration,
  FractureAppearanceSnapshot,
  FractureGenerationHierarchy,
} from './fracture'
import type {
  FractureBondDamageReset,
  FractureBondForcedBreak,
  FractureBondGraph,
} from './fractureCluster'

export type RigidBodyMotionType = 'dynamic' | 'static' | 'kinematic'

export type RigidBodyCollider = 'rectangle' | 'circle' | 'convexPolygon' | 'compoundPolygon'
export type RigidBodyInitialActivation = 'immediately' | 'onImpact'

export interface RigidBodyCollisionFilter {
  /** One category bit, from 1 through 32768. */
  readonly category: number
  /** Accepted categories, as an unsigned 16-bit mask. */
  readonly mask: number
}

export interface RigidBodyMaterial {
  /** Mass per square metre before conversion to Matter's pixel-area density. */
  densityKgPerSquareMeter: number
  friction: number
  restitution: number
  airFriction: number
}

/** User-authored body role and physical settings; no engine/runtime handles. */
export interface RigidBodyAuthoring {
  readonly layerId: string
  readonly motionType: RigidBodyMotionType
  readonly collider: RigidBodyCollider
  /** Optional static-surface policy for explicitly authored Physics Scenes. */
  readonly contactMaterial?: 'authored'
  readonly initialActivation?: RigidBodyInitialActivation
  readonly collisionFilter?: RigidBodyCollisionFilter
  readonly material: RigidBodyMaterial
  readonly initialVelocityPxPerSecond: { readonly x: number; readonly y: number }
  readonly initialAngularVelocityDegPerSecond: number
}

/** Sparse Timeline source for the prescribed visual origin and angle.
 * Track times are local to the recipe's selected Timeline in milliseconds. */
export interface RigidKinematicSource {
  readonly x: number
  readonly y: number
  readonly rotationDeg: number
  readonly tracks: readonly Track[]
}

/** Immutable body compiled from one supported 2D source layer. */
export interface RigidBodySnapshot extends RigidBodyAuthoring {
  readonly bodyId: string
  readonly centerPx: { readonly x: number; readonly y: number }
  readonly angleDeg: number
  readonly widthPx: number
  readonly heightPx: number
  readonly kinematic?: RigidKinematicSource
  /** Convex vertices relative to the body's centre, in composition pixels. */
  readonly colliderVerticesPx?: readonly { readonly x: number; readonly y: number }[]
  /** Non-overlapping convex parts relative to the compound body's centre. */
  readonly colliderPartsPx?: readonly (readonly { readonly x: number; readonly y: number }[])[]
  /** Delayed body activation owned by one topology event. */
  readonly activation?: {
    readonly kind: 'fractureFragment'
    readonly eventId: string
    readonly sourceBodyId: string
    /** Source-body local offset after authored uniform scale, before rotation. */
    readonly sourceLocalOffsetPx: { readonly x: number; readonly y: number }
  }
  readonly visual: {
    readonly widthPx: number
    readonly heightPx: number
    readonly anchorX: number
    readonly anchorY: number
    readonly uniformScale: number
    /** Local centre of mass; rectangle snapshots default to width/2,height/2. */
    readonly centerOfMassLocalPx?: { readonly x: number; readonly y: number }
  }
}

/** Authored condition that replaces one source body with prepared fragments. */
export type RigidFractureTrigger =
  | { readonly kind: 'time' }
  | {
    readonly kind: 'impact'
    /** Pre-solve closing speed at the contact point, in composition pixels/s. */
    readonly minimumRelativeNormalSpeedPxPerSecond: number
    /** Explicit bodies allowed to trigger the source; no implicit scene-wide collision. */
    readonly colliderBodyIds: readonly string[]
  }

/** Optional, explicitly non-physical velocity impulse applied once at fracture. */
export interface RigidFractureExplosion {
  /** Source-local offset from its centre of mass, before source rotation. */
  readonly centerLocalOffsetPx: { readonly x: number; readonly y: number }
  readonly radialVelocityPxPerSecond: number
  /** Composition-space clockwise direction; 0 points right and 90 points down. */
  readonly directionDeg: number
  readonly directionalVelocityPxPerSecond: number
  readonly spinVelocityDegPerSecond: number
  /** Per-fragment multiplier range around one, from 0 (uniform) to 1. */
  readonly variation: number
  readonly seed: number
}

/** One radial external impulse field, in composition pixels and N·s. */
export interface RigidFractureRadialImpulse {
  readonly centerWorldPx: { readonly x: number; readonly y: number }
  readonly radiusPx: number
  readonly impulseNewtonSeconds: number
  readonly falloff: number
}

/** Solver-observed evidence for an impact-triggered topology event. */
export interface RigidFractureImpactRealization {
  readonly kind: 'impact'
  readonly contactBodyId: string
  readonly relativeNormalSpeedPxPerSecond: number
  readonly contactPointPx: { readonly x: number; readonly y: number }
  /** Unit normal pointing from the contact body toward the fracture source. */
  readonly contactNormal: { readonly x: number; readonly y: number }
}

/** One atomic source-to-fragment body replacement at an integer solver tick. */
export interface RigidFractureEvent {
  readonly id: string
  /** Zero until an impact trigger is realized; timed and committed events are positive. */
  readonly timeMs: number
  readonly tick: number
  readonly sourceBodyId: string
  readonly fragmentBodyIds: readonly string[]
  /** Missing on legacy recipes and therefore interpreted as a timed event. */
  readonly trigger?: RigidFractureTrigger
  readonly explosion?: RigidFractureExplosion
  /** Explicit initial pin released at the authored or qualifying contact tick. */
  readonly waitForTrigger?: boolean
  readonly radialImpulse?: RigidFractureRadialImpulse
  readonly realization?: RigidFractureImpactRealization
  /** A valid applied geometry bake whose impact threshold was never reached. */
  readonly outcome?: 'not-triggered'
}

/** One bonded compound-body policy activated by a fracture topology event. */
export interface RigidFractureCluster {
  readonly eventId: string
  readonly strategy: 'compoundBody'
  readonly graph: FractureBondGraph
  /** Canonical authoring schedules consumed by the deterministic solver. */
  readonly forcedBreaks?: readonly FractureBondForcedBreak[]
  readonly damageResets?: readonly FractureBondDamageReset[]
}

/** Compact solver realization of one FRACTURE2 bond break. */
export interface RigidFractureBondBreakEvent {
  readonly tick: number
  readonly timeMs: number
  readonly graphId: string
  readonly bondId: string
  readonly fragmentBodyIds: readonly [string, string]
  readonly load: number
  readonly accumulatedDamage: number
  readonly reason: 'impulse' | 'damage' | 'forced'
  readonly componentIds: readonly string[]
}

/** Authored helper provenance and detached SI field descriptors used at
 * each solver tick. Generated static collider IDs refer to recipe bodies. */
export interface RigidBakeEnvironment {
  readonly helperIds: readonly string[]
  readonly colliderLayerIds: readonly string[]
  readonly accelerations: readonly EnvironmentAcceleration2D[]
}

/** Read-only binding to previously applied geometry and its static parent
 * frame. The bake owns generated keys, while the document owns the geometry. */
export interface AppliedFractureBakeBinding {
  readonly schemaVersion: 1
  readonly worldId: string
  readonly generationId: string
  readonly topologyHash: string
  readonly groupLayerId: string
  /** Composition pixels to group-local pixels, in Canvas affine order. */
  readonly worldToGroup: readonly [number, number, number, number, number, number]
  readonly groupAngleDeg: number
}

export interface RigidBodyBakeRecipe {
  readonly version: 1
  readonly kind: 'rigidPose'
  readonly source: { readonly kind: 'rigidScene'; readonly ownerId: string; readonly revision: string }
  readonly recipeHash: string
  readonly timelineId: string
  readonly startTimeMs: number
  readonly durationMs: number
  readonly stepHz: number
  readonly sampleFps: number
  readonly pixelsPerMeter: number
  readonly gravityMetersPerSecondSquared: { readonly x: number; readonly y: number }
  readonly solverId: 'matter-js'
  readonly solverVersion: '0.20.0'
  readonly bodies: readonly RigidBodySnapshot[]
  readonly environment?: RigidBakeEnvironment
  /** Present only for physics over an already applied fracture group. */
  readonly appliedFracture?: AppliedFractureBakeBinding
  /** Optional first-generation topology events; absent for ordinary rigid bake. */
  readonly fractureEvents?: readonly RigidFractureEvent[]
  /** Optional FRACTURE2 graphs; one graph may own each fracture event. */
  readonly fractureClusters?: readonly RigidFractureCluster[]
  /** Compact realized break sequence; absent on unpublished recipes. */
  readonly fractureBondBreakEvents?: readonly RigidFractureBondBreakEvent[]
  /** Optional FRACTURE3 parent-child lineage and admitted generation budgets. */
  readonly fractureHierarchy?: FractureGenerationHierarchy
  /** Supported source appearance captured for current fracture recipes. */
  readonly fractureAppearance?: FractureAppearanceSnapshot
}

export type RigidPoseCacheHeader = SimulationCacheHeader<'rigidPose'> & {
  readonly bodyIds: readonly string[]
  readonly channels: readonly ['centerX', 'centerY', 'angle']
}

export interface RigidBakeTrackOwnership {
  readonly target: string
  readonly contentHash: string
}

/** One generated fracture layer whose initial portable content is bake-owned. */
export interface RigidBakeLayerOwnership {
  readonly layerId: string
  readonly contentHash: string
}

/** Immutable topology manifest owned by one fracture bake. */
export interface RigidBakeGenerationOwnership {
  readonly generationId: string
  readonly topologyHash: string
}

/**
 * Persisted recipe and generated-content ownership; dense pose samples stay out.
 *
 * The optional fields are an additive schema-v1 extension. Older projects
 * without them remain readable, but destructive fracture lifecycle actions
 * must treat their generated-layer ownership as unverified.
 */
export interface RigidBakeRecord {
  readonly schemaVersion: 1
  readonly id: string
  readonly recipe: RigidBodyBakeRecipe
  readonly sampleCount: number
  readonly tracks: readonly RigidBakeTrackOwnership[]
  readonly generatedLayers?: readonly RigidBakeLayerOwnership[]
  readonly fractureGeneration?: RigidBakeGenerationOwnership
  /** Complete topology ownership for recursive bakes; root-only records omit it. */
  readonly fractureGenerations?: readonly RigidBakeGenerationOwnership[]
  /** Timeline memberships introduced by this bake, not pre-existing entries. */
  readonly timelineLayerIdsAdded?: readonly string[]
}

/** Persistent body authoring. An optional mass in kg takes precedence over
 * density and is converted against the current collider's area for baking. */
export type PhysicsWorldBody = RigidBodyAuthoring & {
  readonly massKg?: number
}

/** Composition milliseconds, fixed-step Hz, playback sample FPS and
 * the world conversion to metres. Gravity axes are in metres/s². */
export interface PhysicsWorldSettings {
  readonly timelineId: string
  readonly startTimeMs: number
  readonly durationMs: number
  readonly stepHz: number
  readonly sampleFps: number
  readonly pixelsPerMeter: number
  readonly gravityX: number
  readonly gravityY: number
}

/** Each endpoint can be free, fixed at its authored rest point, or follow a
 * separately authored layer anchor on the Physics Scene Timeline. */
export type PhysicsRopePin = { readonly kind: 'free' | 'fixed' } | { readonly kind: 'layer'; readonly layerId: string }

/** Editable fixed-topology Rope recipe. Geometry lives in its Mesh2D layer and
 * baked playback in the managed deformation asset. Source positions and total
 * rest length use local pixels, compliance uses m/N, and mass uses kg/node. */
export interface PhysicsRopeAuthoring {
  readonly schemaVersion: 1
  readonly id: string
  readonly layerId: string
  readonly restStartPx: { readonly x: number; readonly y: number }
  readonly restEndPx: { readonly x: number; readonly y: number }
  /** Defaults to the authored endpoint distance. */
  readonly restLengthPx?: number
  readonly segments: number
  readonly widthPx: number
  readonly nodeMassKg: number
  readonly stretchCompliance: number
  readonly bendCompliance: number
  readonly dampingPerSecond: number
  readonly iterations: number
  readonly initialVelocityPxPerSecond: { readonly x: number; readonly y: number }
  readonly startPin: PhysicsRopePin
  readonly endPin: PhysicsRopePin
}

/** Planar fabric over existing stable Mesh2D vertices and pins. Surface
 * density is kg/m² and all three distance compliances use m/N. */
export interface PhysicsClothAuthoring {
  readonly schemaVersion: 1
  readonly id: string
  readonly layerId: string
  readonly surfaceDensityKgPerSquareMeter: number
  readonly stretchCompliance: number
  readonly shearCompliance: number
  readonly bendCompliance: number
  readonly dampingPerSecond: number
  readonly iterations: number
  readonly collisionRadiusPx: number
  /** Optional root layer. Pins preserve their offsets from its bake-start pose. */
  readonly pinTargetLayerId?: string
}

/** Axis-aligned composition-pixel region for planar simulation source tools. */
export interface PhysicsRegionPx {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Editable single-phase Liquid source. Density is areal (kg/m²).
 * Render style and accepted file references belong to its output layer. */
export interface PhysicsFluidAuthoring {
  readonly schemaVersion: 1
  readonly id: string
  readonly layerId: string
  readonly boundsPx: PhysicsRegionPx
  readonly emitterPx: PhysicsRegionPx & {
    readonly rate: number
    readonly initialCount: number
    readonly seed: number
  }
  readonly drainPx?: PhysicsRegionPx
  readonly spacingPx: number
  readonly restDensityKgM2: number
  readonly iterations: number
}

/** Optional reaction for the Smoke solver. Fuel is a dimensionless mass
 * fraction, ignition and heat release use K, and the rates use s⁻¹. */
export interface PhysicsFlameCombustion {
  readonly fuelPerSecond: number
  readonly ignitionK: number
  readonly burnRate: number
  readonly heatReleaseK: number
  readonly smokeYield: number
}

/** Planar smoke recipe in composition pixels with Kelvin and SI source rates.
 * The worker uses scaled domain lengths and outputs two cell-centred fields. */
export interface PhysicsGasAuthoring {
  readonly schemaVersion: 1
  readonly id: string
  readonly layerId: string
  readonly domainPx: PhysicsRegionPx
  readonly emitterPx: PhysicsRegionPx
  readonly cellSizePx: number
  readonly smokePerSecond: number
  readonly heatPerSecond: number
  readonly emitterVelocityX: number
  readonly emitterVelocityY: number
  readonly ambientK: number
  readonly thermalLift: number
  readonly smokeWeight: number
  readonly smokeDecay: number
  readonly cooling: number
  readonly openTop: boolean
  readonly combustion?: PhysicsFlameCombustion
}

/** One explicit 2D world per composition. Fresh artwork has no membership.
 * Stable layer IDs permit missing-source diagnostics after an edit or import.
 */
export interface PhysicsWorldAuthoring {
  readonly schemaVersion: 1
  readonly id: string
  readonly bodies: readonly PhysicsWorldBody[]
  readonly settings?: PhysicsWorldSettings
  /** Stable editor helper IDs explicitly participating in this world. */
  readonly helperIds?: readonly string[]
  readonly ropes?: readonly PhysicsRopeAuthoring[]
  readonly cloths?: readonly PhysicsClothAuthoring[]
  readonly fluids?: readonly PhysicsFluidAuthoring[]
  readonly gases?: readonly PhysicsGasAuthoring[]
}

/** Optional 2D physics authoring state. Runtime engine objects never enter it. */
export interface PhysicsSceneData {
  readonly schemaVersion: 1
  readonly rigidBakes: readonly RigidBakeRecord[]
  readonly world?: PhysicsWorldAuthoring
  /** Realized immutable topology; dense per-frame pose samples remain external. */
  readonly fractureGenerations?: readonly AnyFractureGeneration[]
}
