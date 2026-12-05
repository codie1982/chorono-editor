import type { ParticleMeasurement, ParticleEvent, ParticleHit, ParticleVector } from '../inspection'
import type { ParticleColliderMotion, ParticleSweepHit } from '../collision/ParticleCollider'
import type { ParticleGraphNode } from '../graph'
import type { ParticleProgram } from './ParticleProgramCompiler'
import type { ParticleNodeParameters } from './ParticleSimulationSource'

/** Mutable tick-local record; only the owning runtime and its synchronous kernels write it. */
export type MutableSimulationParticle = { -readonly [K in keyof ParticleMeasurement]: ParticleMeasurement[K] } & {
  sourceNodeId: string
  bornTick: number
  previousPosition: ParticleVector
  proposedPosition: ParticleVector
  activeStart: number
  activeEnd: number
  stateTimeSeconds: number
  /** Runtime-only kinematic material point. Published frames carry positions only. */
  surface?: ParticleSurfaceFollower
}

export interface ParticleSurfaceFollower {
  readonly position: ParticleVector
  at(timeSeconds: number): ParticleVector
}

/** Borrowed immutable placement source. Its signature covers all physical inputs, excluding editor selection and appearance. */
export interface ParticleEmissionPlacement {
  readonly signature: string
  readonly error?: string
  /** Return a sampled Y-up point in simulation metres, or undefined for an unbound source node. */
  sample(nodeId: string, u: number, v: number, w: number): readonly [number, number, number] | undefined
}

/** Numerical/scene integration boundary; no renderer, DOM, storage or job handle enters kernels. */
export interface ParticleSimulationEnvironment {
  readonly originTimeMs?: number
  readonly dependencyHash: string
  readonly emitterPlacement?: ParticleEmissionPlacement
  /** Immutable authored physics parameters sampled at one interval start, in local SI seconds. */
  readonly sampleParameters?: (timeSeconds: number) => ReadonlyMap<string, ParticleNodeParameters>
  toWorld(value: ParticleVector, timeSeconds: number, point: boolean): ParticleVector
  toLocal(value: ParticleVector, timeSeconds: number, point: boolean): ParticleVector
  localVelocity(position: ParticleVector, velocity: ParticleVector, timeSeconds: number): ParticleVector
  worldVelocity(localPosition: ParticleVector, localVelocity: ParticleVector, timeSeconds: number): ParticleVector
  sampleLayer(layerId: string, boundary: 'outline' | 'fill', u: number, v: number, timeSeconds: number): ParticleVector
  bindLayerSurface?(layerId: string, boundary: 'outline' | 'fill', u: number, v: number, timeSeconds: number): ParticleSurfaceFollower
  samplePointHelper?(id: string): ParticleVector
  recordedEvent?(nodeId: string): { readonly timeSeconds: number; readonly id: string } | undefined
  recordedPosition?(nodeId: string, timeSeconds: number): ParticleVector | undefined
  accelerationHelper?(id: string): (position: ParticleVector) => ParticleVector
  colliders(startTimeSeconds: number, endTimeSeconds: number): readonly ParticleColliderMotion[]
}

export interface ParticleField {
  readonly kind: 'field'
  readonly role: 'acceleration' | 'damping' | 'attribute'
  readonly sample: (particle: MutableSimulationParticle, durationSeconds: number) => number | ParticleVector
}
export type ParticleRuntimeValue =
  | { readonly kind: 'scalar'; readonly value: number }
  | { readonly kind: 'vector'; readonly value: ParticleVector }
  | { readonly kind: 'particles'; readonly ids: readonly string[]; readonly version: string }
  | { readonly kind: 'mask'; readonly ids: ReadonlySet<string>; readonly ownerVersion: string }
  | { readonly kind: 'events'; readonly events: readonly ParticleEvent[]; readonly candidates?: ReadonlyMap<string, ParticleSweepHit>; readonly motions?: readonly ParticleColliderMotion[] }
  | ParticleField

/** Shared synchronous tick authority. Outputs/records are not exposed until every kernel succeeds. */
export interface ParticleTickContext {
  readonly program: ParticleProgram
  readonly environment: ParticleSimulationEnvironment
  readonly particles: ReadonlyMap<string, MutableSimulationParticle>
  readonly tick: number
  readonly start: number
  readonly end: number
  readonly duration: number
  readonly generation: number
  readonly events: ParticleEvent[]
  readonly hits: ParticleHit[]
  readonly contacts: Map<string, Set<string>>
  parameters(node: ParticleGraphNode): ParticleNodeParameters
  input(node: ParticleGraphNode, port: string): readonly ParticleRuntimeValue[]
  output(node: ParticleGraphNode, port: string, value: ParticleRuntimeValue): void
  spawn(sourceNodeId: string, position: ParticleVector, time: number, template?: { parent: MutableSimulationParticle; event: ParticleEvent; params: ParticleNodeParameters }, recordedEventId?: string): MutableSimulationParticle
  emit(event: Omit<ParticleEvent, 'id' | 'tick' | 'substep'> & { readonly id?: string }): ParticleEvent
  deferBirth(sourceNodeId: string, position: ParticleVector, parent: MutableSimulationParticle, event: ParticleEvent, params: ParticleNodeParameters): void
}

/** Resolve one particle set without inventing an implicit whole-system selection. */
export function runtimeParticleSet(context: ParticleTickContext, node: ParticleGraphNode): Extract<ParticleRuntimeValue, { kind: 'particles' }> {
  const input = context.input(node, 'particles')[0]
  if (!input || input.kind !== 'particles') throw new Error(`${node.id}: missing runtime particle set`)
  return input
}

/** A per-particle field is sampled only with an explicit particle context. */
export function runtimeSample(value: ParticleRuntimeValue, particle: MutableSimulationParticle, duration: number): number | ParticleVector {
  if (value.kind === 'scalar' || value.kind === 'vector') return value.value
  if (value.kind === 'field') return value.sample(particle, duration)
  throw new Error('A data socket received a set/event/mask value')
}
