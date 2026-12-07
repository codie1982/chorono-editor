import type { ParticleNodeKind } from '../graph'
import type { ParticleNodeParameters } from './ParticleSimulationSource'

const number = { type: 'number', minimum: -1e6, maximum: 1e6 }
const positive = { type: 'number', exclusiveMinimum: 0, maximum: 1e6 }
const nonnegative = { type: 'number', minimum: 0, maximum: 1e6 }
const integer = { type: 'integer', minimum: 0, maximum: 4096 }
const vector = { type: 'array', minItems: 2, maxItems: 3, items: number }
const text = { type: 'string', maxLength: 96 }
const ids = { type: 'array', maxItems: 256, uniqueItems: true, items: { ...text, minLength: 1 } }

/** Shared parameter vocabulary; kind-specific key lists below are the sole field owners. */
const properties = {
  rate: nonnegative, count: integer, timeSeconds: nonnegative,
  shape: { enum: ['point', 'rectangle', 'circle', 'path', 'pointHelper', 'recordedParticle', 'box', 'sphere'] }, position: vector, extent: vector, radius: positive,
  gridColumns: { type: 'integer', minimum: 1, maximum: 4096 },
  gridRows: { type: 'integer', minimum: 1, maximum: 4096 },
  gridSpacingX: positive, gridSpacingY: positive,
  targetLayerId: { type: 'string', maxLength: 128 },
  distanceMeters: positive,
  minVisualScale: { type: 'number', minimum: 0, maximum: 16 },
  maxVisualScale: { type: 'number', minimum: 0, maximum: 16 },
  sourceLayerId: text, boundary: { enum: ['outline', 'fill'] }, velocity: vector, velocityJitter: vector,
  followSurface: { type: 'boolean' }, pointHelperId: { type: 'string', maxLength: 128 },
  recordingLayerId: text, recordingParticleId: { type: 'string', pattern: '^([1-9][0-9]{0,19})?$' },
  recordingEventId: { type: 'string', maxLength: 256 },
  acceleration: vector, helperId: { type: 'string', pattern: '^[A-Za-z0-9_-]{0,128}$' }, lifetimeSeconds: positive, lifetimeMinSeconds: positive, lifetimeMaxSeconds: positive, radiusMeters: positive, group: text,
  value: { anyOf: [number, vector] }, broadcast: { type: 'boolean' }, operation: { enum: ['replace', 'add'] },
  drag: nonnegative, operator: { enum: ['lt', 'lte', 'gt', 'gte', 'eq'] }, threshold: number,
  component: { enum: ['x', 'y', 'z', 'magnitude'] }, fieldCombine: { enum: ['sum', 'force-then-drag'] }, colliderIds: ids,
  response: { enum: ['bounce', 'slide', 'kill'] }, restitution: { type: 'number', minimum: 0, maximum: 1 }, friction: { type: 'number', minimum: 0, maximum: 1 },
  skinMeters: { type: 'number', minimum: 0, maximum: 1 }, maxContacts: { type: 'integer', minimum: 1, maximum: 8 },
  eventTypes: { type: 'array', maxItems: 5, uniqueItems: true, items: { enum: ['birth', 'hit', 'contact-begin', 'contact-end', 'death'] } },
  maxDepth: { type: 'integer', minimum: 0, maximum: 8 }, cooldownTicks: { type: 'integer', minimum: 1, maximum: 36000 },
  curveDurationSeconds: positive, stops: { type: 'array', minItems: 1, maxItems: 128, items: {
    type: 'object', required: ['t', 'value'], additionalProperties: false,
    properties: { t: { type: 'number', minimum: 0, maximum: 1 }, value: number },
  } }, limit: { type: 'integer', minimum: 1, maximum: 4096 },
} as const

const source = ['rate', 'shape', 'position', 'extent', 'radius', 'sourceLayerId', 'boundary',
  'followSurface', 'pointHelperId', 'recordingLayerId', 'recordingParticleId', 'recordingEventId'] as const
/** Per-node schema keys; unsupported parameters fail, rather than silently doing nothing. */
const keys: Record<ParticleNodeKind, readonly (keyof ParticleNodeParameters)[]> = {
  'source.emitRate': source,
  'source.emitBurst': ['count', 'timeSeconds', ...source.filter(key => key !== 'rate'), 'gridColumns', 'gridRows', 'gridSpacingX', 'gridSpacingY'],
  'source.emitMesh': ['rate', 'position', 'sourceLayerId', 'boundary', 'followSurface'],
  'state.initialize': ['velocity', 'velocityJitter', 'lifetimeSeconds', 'lifetimeMinSeconds', 'lifetimeMaxSeconds', 'radiusMeters', 'group'],
  'state.readAttribute': [], 'state.writeAttribute': ['value', 'broadcast', 'operation'], 'state.setLifetime': ['lifetimeSeconds'], 'state.ageAndKill': [],
  'field.gravity': ['acceleration', 'helperId'], 'field.wind': ['acceleration', 'velocity', 'drag', 'helperId'], 'field.drag': ['drag'],
  'select.group': ['group'], 'select.attribute': ['operator', 'threshold', 'component'],
  'solve.integrate': ['fieldCombine'], 'solve.queryCollision': ['colliderIds'],
  'solve.resolveCollision': ['response', 'restitution', 'friction', 'skinMeters', 'maxContacts'],
  'event.filter': ['eventTypes', 'colliderIds'], 'event.spawn': ['count', 'maxDepth', 'cooldownTicks', 'velocity', 'lifetimeSeconds', 'radiusMeters', 'group'],
  'data.scalar': ['value'], 'data.vector': ['value'], 'data.sampleCurve': ['timeSeconds', 'curveDurationSeconds', 'stops'], 'data.transform': [],
  'output.particles': [], 'output.debug': ['limit'],
  'output.distanceToPoint': ['pointHelperId', 'targetLayerId', 'distanceMeters', 'minVisualScale', 'maxVisualScale'],
}

/** Build an exact per-kind parameter schema; scalar/vector value dimensions are checked by the executable compiler. */
export function particleParameterSchema(kind: ParticleNodeKind): object {
  const schema: Record<string, object> = Object.fromEntries(keys[kind].map(key => [key, properties[key]]))
  if (kind === 'source.emitBurst') schema.shape = { enum: [...properties.shape.enum, 'grid'] }
  return { type: 'object', additionalProperties: false, properties: schema }
}

/** Defaults are applied only to a Grid burst so older burst recipes retain their hashes. */
export const DEFAULT_PARTICLE_GRID = { gridColumns: 10, gridRows: 10, gridSpacingX: .5, gridSpacingY: .5 } as const

/** Owned dimension-specific defaults, serialized explicitly when a node is created. */
export function defaultParticleParameters(kind: ParticleNodeKind, dimensions: 2 | 3): ParticleNodeParameters {
  const zero = dimensions === 2 ? [0, 0] as const : [0, 0, 0] as const
  switch (kind) {
    case 'source.emitRate': return { rate: 10, shape: 'point', position: zero, extent: dimensions === 2 ? [1, 1] : [1, 1, 1], radius: 0.5, sourceLayerId: '', boundary: 'outline' }
    case 'source.emitMesh': return { rate: 10, position: zero, sourceLayerId: '', boundary: 'fill' }
    case 'source.emitBurst': {
      const { rate: _rate, ...emission } = defaultParticleParameters('source.emitRate', dimensions)
      return { ...emission, count: 10, timeSeconds: 0 }
    }
    case 'state.initialize': return { velocity: zero, velocityJitter: zero, lifetimeSeconds: 3, radiusMeters: 0.02, group: 'main' }
    case 'state.writeAttribute': return { value: zero, broadcast: false, operation: 'replace' }
    case 'state.setLifetime': return { lifetimeSeconds: 3 }
    case 'field.gravity': return { acceleration: dimensions === 2 ? [0, 9.81] : [0, -9.81, 0] }
    case 'field.wind': return { acceleration: zero, velocity: zero, drag: 1 }
    case 'field.drag': return { drag: 0.1 }
    case 'select.group': return { group: 'main' }
    case 'select.attribute': return { operator: 'gte', threshold: 0, component: 'magnitude' }
    case 'solve.integrate': return { fieldCombine: 'force-then-drag' }
    case 'solve.queryCollision': return { colliderIds: [] }
    case 'solve.resolveCollision': return { response: 'bounce', restitution: 0.5, friction: 0, skinMeters: 0.001, maxContacts: 8 }
    case 'event.filter': return { eventTypes: ['hit'], colliderIds: [] }
    case 'event.spawn': return { count: 1, maxDepth: 1, cooldownTicks: 1, velocity: zero, lifetimeSeconds: 0.5, radiusMeters: 0.01, group: 'secondary' }
    case 'data.scalar': return { value: 0 }
    case 'data.vector': return { value: zero }
    case 'data.sampleCurve': return { timeSeconds: 0, curveDurationSeconds: 1, stops: [{ t: 0, value: 0 }, { t: 1, value: 1 }] }
    case 'output.debug': return { limit: 200 }
    case 'output.distanceToPoint': return { pointHelperId: '', targetLayerId: '', distanceMeters: 2, minVisualScale: .18, maxVisualScale: 1 }
    default: return {}
  }
}
