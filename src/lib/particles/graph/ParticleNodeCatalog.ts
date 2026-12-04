import type {
  ParticleAttribute, ParticleGraphNode, ParticleGraphStage, ParticleNodeTypeOptions,
  ParticlePort, ParticlePortType, ParticleUnit,
} from './ParticleGraphTypes'

/** Catalogue metadata describes topology, not installed solver kernels or GPU capabilities. */
export interface ParticleNodeDefinition {
  readonly stage: ParticleGraphStage
  readonly inputs: readonly ParticlePort[]
  readonly outputs: readonly ParticlePort[]
  readonly writes: readonly ParticleAttribute[]
}

/** Construct a socket; all objects returned by catalogue resolution are caller-owned. */
function port(id: string, kind: ParticlePortType['kind'], unit?: ParticleUnit, space?: ParticlePortType['space']): ParticlePort {
  return { id, type: { kind, ...(unit ? { unit } : {}), ...(space ? { space } : {}) } }
}

/** Scalar attributes carry SI units; vector attributes also require explicit coordinate space. */
function attributePort(id: string, attribute: ParticleAttribute, field: boolean, space: 'emitter' | 'world'): ParticlePort {
  const vector = attribute === 'position' || attribute === 'velocity'
  const unit = attribute === 'velocity' ? 'm/s' : attribute === 'age' || attribute === 'lifetime' ? 's' : 'm'
  return port(id, vector ? (field ? 'fieldVector' : 'vector') : (field ? 'fieldScalar' : 'scalar'), unit, vector ? space : undefined)
}

export const PARTICLE_NODE_KINDS = [
  'source.emitRate', 'source.emitBurst', 'source.emitMesh',
  'state.initialize', 'state.readAttribute', 'state.writeAttribute', 'state.setLifetime', 'state.ageAndKill',
  'field.gravity', 'field.wind', 'field.drag', 'select.group', 'select.attribute',
  'solve.integrate', 'solve.queryCollision', 'solve.resolveCollision', 'event.filter', 'event.spawn',
  'data.scalar', 'data.vector', 'data.sampleCurve', 'data.transform', 'output.particles', 'output.debug',
  'output.distanceToPoint',
] as const
export type ParticleNodeKind = typeof PARTICLE_NODE_KINDS[number]

/** The only configurable type keys accepted by each draft node, with deterministic defaults. */
export const PARTICLE_NODE_TYPE_KEYS: Readonly<Partial<Record<ParticleNodeKind, readonly (keyof ParticleNodeTypeOptions)[]>>> = {
  'state.readAttribute': ['attribute', 'space'], 'state.writeAttribute': ['attribute', 'space'],
  'select.attribute': ['attribute', 'space'], 'field.wind': ['windMode'],
  'data.scalar': ['unit', 'numeric'], 'data.vector': ['unit', 'space', 'sampling'],
  'data.sampleCurve': ['unit', 'sampling'], 'data.transform': ['unit', 'space', 'sampling'],
}

/**
 * Resolve the registered particle socket signatures. Defaults are world space, dimensionless
 * data, position attribute and acceleration wind. Literal → field broadcast and
 * field combination are deliberately not implicit; a topology check cannot add kernels.
 * Each call owns its arrays; no mutable catalogue state is shared between callers.
 */
export function particleNodeDefinition(node: ParticleGraphNode): ParticleNodeDefinition | undefined {
  const types = node.types ?? {}, space = types.space ?? 'world', unit = types.unit ?? '1'
  const attribute = types.attribute ?? 'position'
  const scalarKind = types.sampling === 'particle' ? 'fieldScalar' : 'scalar'
  const vectorKind = types.sampling === 'particle' ? 'fieldVector' : 'vector'
  const particles = port('particles', 'particles'), events = port('events', 'events')
  const acceleration = port('acceleration', 'fieldVector', 'm/s2', 'world')
  /** Build one immutable-signature description without retaining node source references. */
  const def = (stage: ParticleGraphStage, inputs: ParticlePort[], outputs: ParticlePort[], writes: ParticleAttribute[] = []): ParticleNodeDefinition => ({ stage, inputs, outputs, writes })
  switch (node.kind as ParticleNodeKind) {
    case 'source.emitRate': return def('birth', [particles, port('rate', 'scalar', 'particle/s')], [particles])
    case 'source.emitBurst': return def('birth', [particles, events, port('count', 'int', '1')], [particles])
    case 'source.emitMesh': return def('birth', [particles, port('mesh', 'mesh', 'm', 'world'), port('rate', 'scalar', 'particle/s')], [particles])
    case 'state.initialize': return def('initialize', [particles], [particles], ['position', 'velocity', 'age', 'lifetime', 'size'])
    case 'state.readAttribute': return def('field', [particles], [attributePort('value', attribute, true, space)])
    case 'state.writeAttribute': return def('selection', [particles, attributePort('value', attribute, true, space), port('mask', 'mask')], [particles], [attribute])
    case 'state.setLifetime': return def('initialize', [particles, port('lifetime', 'scalar', 's')], [particles], ['lifetime'])
    case 'state.ageAndKill': return def('death', [particles], [particles, events], ['age'])
    case 'field.gravity': return def('field', [port('acceleration', 'vector', 'm/s2', 'world')], [acceleration])
    case 'field.wind': return types.windMode === 'targetVelocity'
      ? def('field', [port('velocity', 'vector', 'm/s', 'world'), port('drag', 'scalar', '1/s')], [acceleration])
      : def('field', [port('acceleration', 'vector', 'm/s2', 'world')], [acceleration])
    case 'field.drag': return def('field', [port('drag', 'scalar', '1/s')], [acceleration])
    case 'select.group': return def('selection', [particles], [port('mask', 'mask')])
    case 'select.attribute': return def('selection', [particles, attributePort('threshold', attribute, false, space)], [port('mask', 'mask')])
    case 'solve.integrate': return def('integrate', [particles, acceleration], [particles], ['position', 'velocity'])
    case 'solve.queryCollision': return def('query', [particles, port('colliders', 'colliders', 'm', 'world')], [events])
    case 'solve.resolveCollision': return def('resolve', [particles, events], [particles], ['position', 'velocity'])
    case 'event.filter': return def('events', [events], [events])
    case 'event.spawn': return def('events', [events], [port('nextTickBirths', 'events')])
    case 'data.scalar': return def('data', [], [port('value', types.numeric === 'int' ? 'int' : 'scalar', unit)])
    case 'data.vector': return def('data', ['x', 'y', 'z'].map(id => port(id, scalarKind, unit)), [port('value', vectorKind, unit, space)])
    case 'data.sampleCurve': return def('data', [port('time', scalarKind, 's')], [port('value', scalarKind, unit)])
    case 'data.transform': return def('data', [port('value', vectorKind, unit, space === 'world' ? 'emitter' : 'world')], [port('value', vectorKind, unit, space)])
    case 'output.distanceToPoint': return def('output', [particles], [particles])
    case 'output.particles': return def('output', [particles], [])
    case 'output.debug': return def('output', [particles, events], [])
    default: return undefined
  }
}
