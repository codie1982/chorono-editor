/** Physics dimensions used by the new graph; legacy pixel/ms emitter data is unchanged. */
export type ParticleUnit = '1' | 'm' | 's' | 'm/s' | 'm/s2' | '1/s' | 'particle/s'
/** A plane has two components. World3d vectors have three; no implicit projection exists. */
export type ParticleSpatialMode = 'plane2d' | 'world3d'
export type ParticleSpace = 'emitter' | 'world'
export type ParticleAttribute = 'position' | 'velocity' | 'age' | 'lifetime' | 'size'

/** Socket contracts distinguish sampled fields from literals and event streams from sets. */
export interface ParticlePortType {
  readonly kind: 'scalar' | 'vector' | 'fieldScalar' | 'fieldVector' | 'particles' | 'events' | 'mask' | 'colliders' | 'mesh' | 'int'
  readonly unit?: ParticleUnit
  readonly space?: ParticleSpace
}

export interface ParticlePort {
  readonly id: string
  readonly type: ParticlePortType
}

/** Serialized type configuration only. Numerical node parameters arrive with their kernels. */
export interface ParticleNodeTypeOptions {
  readonly unit?: ParticleUnit
  readonly space?: ParticleSpace
  readonly attribute?: ParticleAttribute
  readonly windMode?: 'acceleration' | 'targetVelocity'
  /** Explicit per-particle field construction/sampling; uniform is the legacy literal signature. */
  readonly sampling?: 'uniform' | 'particle'
  readonly numeric?: 'scalar' | 'int'
}

/** Fixed solver stages, independent of editor card coordinates and insertion order. */
export const PARTICLE_GRAPH_STAGES = [
  'data', 'birth', 'initialize', 'field', 'selection', 'integrate', 'query', 'resolve', 'events', 'death', 'output',
] as const
export type ParticleGraphStage = typeof PARTICLE_GRAPH_STAGES[number]

/** Draft topology record, separate from the legacy flow stub and from an executable asset. */
export interface ParticleGraphNode {
  readonly id: string
  readonly kind: string
  readonly types?: ParticleNodeTypeOptions
}

export interface ParticleGraphLink {
  readonly from: { readonly node: string; readonly port: string }
  readonly to: { readonly node: string; readonly port: string }
}

/**
 * Portable, bounded topology draft. Version 1 describes type/stage structure only;
 * it is not yet a scene field or a claim of runtime/backend support.
 */
export interface ParticleGraphTopology {
  readonly version: 1
  readonly spatialMode: ParticleSpatialMode
  readonly nodes: readonly ParticleGraphNode[]
  readonly links: readonly ParticleGraphLink[]
}

/** Structured source location for editor/MCP consumers. Validation never changes the graph. */
export interface ParticleGraphDiagnostic {
  readonly code: 'schema' | 'duplicate-node' | 'port' | 'type' | 'input-writer' | 'stage' | 'cycle' | 'attribute-writer'
  readonly message: string
  readonly nodeId?: string
  readonly portId?: string
  readonly linkIndex?: number
}
