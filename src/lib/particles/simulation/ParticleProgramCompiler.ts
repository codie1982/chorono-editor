import { assertParticleProgramOwnership } from './ParticleProgramOwnership'
import Ajv from 'ajv'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { measureJson } from '@/lib/format/json'
import { ParticleGraphCompiler, PARTICLE_NODE_KINDS, particleGraphTopologySchema } from '../graph'
import type { ParticleNodeKind } from '../graph'
import { DEFAULT_PARTICLE_GRID, defaultParticleParameters, particleParameterSchema } from './ParticleParameterSchema'
import { particlePhysicsTopology } from './ParticlePresentationGraph'
import { particleLifetimeRange } from './ParticleLifetimeRange'
import type { ParticleNodeParameters, ParticleSimulationSource } from './ParticleSimulationSource'

const id = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,96}$' }
const finite = { type: 'number', minimum: -1e6, maximum: 1e6 }
const vector3 = { type: 'array', minItems: 3, maxItems: 3, items: finite }
const ajv = new Ajv({ strict: false })
const parameterValidators = new Map(PARTICLE_NODE_KINDS.map(kind => [kind, ajv.compile(particleParameterSchema(kind))]))
export const particleSimulationSourceSchema = {
  type: 'object', required: ['version', 'profile', 'asset', 'instance', 'settings', 'colliders'], additionalProperties: false,
  properties: {
    version: { const: 1 }, profile: { const: 'cpu-reference-v1' },
    asset: { type: 'object', required: ['version', 'id', 'topology', 'parameters', 'positions'], additionalProperties: false,
      properties: { version: { const: 1 }, id, topology: particleGraphTopologySchema,
        parameters: { type: 'object', maxProperties: 256, propertyNames: id, additionalProperties: { type: 'object' } },
        positions: { type: 'object', maxProperties: 256, propertyNames: id, additionalProperties: { type: 'object', required: ['x', 'y'], additionalProperties: false, properties: { x: finite, y: finite } } },
      } },
    instance: { type: 'object', required: ['id', 'assetId', 'seed', 'generation'], additionalProperties: false,
      properties: { id, assetId: id, seed: { type: 'integer', minimum: 0, maximum: 0xffffffff }, generation: { type: 'integer', minimum: 0, maximum: 0xffffffff } } },
    settings: { type: 'object', required: ['stepHz', 'durationSeconds', 'metersPerPixel', 'maxParticles', 'maxEventsPerTick'], additionalProperties: false,
      properties: { stepHz: { type: 'integer', minimum: 1, maximum: 240 }, durationSeconds: { type: 'number', exclusiveMinimum: 0, maximum: 600 },
        metersPerPixel: { type: 'number', minimum: 0.000001, maximum: 1 }, maxParticles: { type: 'integer', minimum: 1, maximum: 4096 }, maxEventsPerTick: { type: 'integer', minimum: 1, maximum: 32768 } } },
    colliders: { type: 'array', maxItems: 256, items: { type: 'object', additionalProperties: false,
      required: ['id', 'objectId', 'enabled', 'profile', 'thicknessMeters'], properties: {
        id, objectId: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,128}$' }, sourceKind: { const: 'helper' },
        enabled: { type: 'boolean' }, profile: { enum: ['solid2d', 'outline2d', 'plane3d', 'sphere3d', 'box3d'] },
        thicknessMeters: { type: 'number', minimum: 0, maximum: 10 },
        primitive: { type: 'object', required: ['center', 'normal', 'halfExtents', 'radius'], additionalProperties: false,
          properties: { center: vector3, normal: vector3, halfExtents: vector3, radius: { type: 'number', exclusiveMinimum: 0, maximum: 1e6 } } },
      } } },
  },
}
const sourceValidator = ajv.compile<ParticleSimulationSource>(particleSimulationSourceSchema)

/** Validate editable portable source, allowing disconnected/incomplete graphs while rejecting unknown schema/parameters. */
export function assertParticleSimulationDraft(value: unknown): asserts value is ParticleSimulationSource {
  measureJson(value, { maxBytes: 1024 ** 2, maxChars: 1024 ** 2, maxNodes: 50000 })
  if (!sourceValidator(value)) throw new Error(`Particle source schema: ${sourceValidator.errors?.[0]?.instancePath} ${sourceValidator.errors?.[0]?.message}`)
  const ids = new Set(value.asset.topology.nodes.map(node => node.id))
  if (ids.size !== value.asset.topology.nodes.length || Object.keys(value.asset.parameters).some(key => !ids.has(key))
    || Object.keys(value.asset.positions).some(key => !ids.has(key))) throw new Error('Particle draft has duplicate/orphan node ownership')
  for (const node of value.asset.topology.nodes) {
    if (!parameterValidators.get(node.kind as ParticleNodeKind)!(value.asset.parameters[node.id] ?? {})) throw new Error(`Particle node ${node.id}: invalid parameters`)
  }
}

/** Normalized, owned source and deterministic execution order; no resources or jobs are acquired. */
export interface ParticleProgram {
  readonly source: ParticleSimulationSource
  readonly nodeOrder: readonly string[]
  readonly sourceHash: string
  readonly dimensions: 2 | 3
}

/**
 * Executable-source validation for the bounded basic-particles-v1 profile.
 * Extends the existing topology compiler with explicit per-particle data
 * sampling, force/drag combination and required particle/event inputs. Source
 * normalization fills owned defaults; no input mutation, casts between spatial
 * profiles, silent unsupported geometry or kernel omission is permitted.
 */
export class ParticleProgramCompiler {
  /** Validate portable source and return an owned program, or throw a node-specific diagnostic. */
  compile(value: unknown): ParticleProgram {
    assertParticleSimulationDraft(value)
    const source = structuredClone(value), { asset, instance, settings } = source
    if (instance.assetId !== asset.id) throw new Error('Particle instance asset binding is stale')
    const dimensions = asset.topology.spatialMode === 'plane2d' ? 2 : 3
    const nodes = new Map(asset.topology.nodes.map(node => [node.id, node]))
    if (Object.keys(asset.parameters).some(key => !nodes.has(key)) || Object.keys(asset.positions).some(key => !nodes.has(key))) throw new Error('Particle graph contains orphan parameter/layout owners')
    const parameters: Record<string, ParticleNodeParameters> = {}
    for (const node of asset.topology.nodes) {
      const kind = node.kind as ParticleNodeKind, raw = asset.parameters[node.id] ?? {}
      const p = { ...defaultParticleParameters(kind, dimensions), ...(raw.shape === 'grid' ? DEFAULT_PARTICLE_GRID : {}), ...raw }
      if (kind === 'state.writeAttribute' && raw.value === undefined && !['position', 'velocity'].includes(node.types?.attribute ?? 'position')) p.value = 0
      for (const key of ['position', 'extent', 'velocity', 'velocityJitter', 'acceleration'] as const) {
        if (p[key] && p[key]!.length !== dimensions) throw new Error(`Particle node ${node.id}.${key}: vector dimension mismatch`)
      }
      if (p.lifetimeMinSeconds !== undefined || p.lifetimeMaxSeconds !== undefined) {
        if (dimensions !== 2) throw new Error(`Particle node ${node.id}: lifetime ranges require plane2d`)
        particleLifetimeRange(p, node.id)
      }
      if (p.extent?.some(n => n < 0) || p.velocityJitter?.some(n => n < 0)) throw new Error(`Particle node ${node.id}: negative extent/jitter`)
      if (p.shape && (dimensions === 2 ? ['box', 'sphere'] : ['rectangle', 'circle', 'path', 'pointHelper', 'recordedParticle', 'grid']).includes(p.shape)) throw new Error(`Particle node ${node.id}: unsupported emitter profile`)
      if (p.shape === 'grid' && p.gridColumns! * p.gridRows! > Math.min(settings.maxParticles, settings.maxEventsPerTick))
        throw new Error(`Particle node ${node.id}: Grid birth count exceeds particle or event capacity`)
      if (kind === 'source.emitMesh' && (dimensions !== 2 || !p.sourceLayerId)) throw new Error(`Particle node ${node.id}: emitMesh requires a supported 2D source layer`)
      if (p.shape === 'path' && !p.sourceLayerId) throw new Error(`Particle node ${node.id}: path source is missing`)
      if (p.shape === 'pointHelper' && !p.pointHelperId) throw new Error(`Particle node ${node.id}: choose a Point Helper`)
      if (p.shape === 'recordedParticle' && (!p.recordingLayerId || !p.recordingParticleId))
        throw new Error(`Particle node ${node.id}: choose an applied recording and a stable particle ID`)
      if (p.shape === 'recordedParticle' && p.recordingEventId && kind !== 'source.emitBurst')
        throw new Error(`Particle node ${node.id}: a recorded event requires a burst source`)
      if (p.followSurface && kind !== 'source.emitMesh' && p.shape !== 'path')
        throw new Error(`Particle node ${node.id}: Follow Surface requires geometry emission`)
      if (p.component === 'z' && dimensions === 2) throw new Error(`Particle node ${node.id}: no z component in plane2d`)
      if (kind === 'data.scalar' && typeof p.value !== 'number' || kind === 'data.vector' && (!Array.isArray(p.value) || p.value.length !== dimensions)) throw new Error(`Particle node ${node.id}: literal type mismatch`)
      if (node.types?.numeric === 'int' && (!Number.isSafeInteger(p.value) || (node.types.unit ?? '1') !== '1')) throw new Error(`Particle node ${node.id}: Int requires an exact dimensionless integer`)
      if (kind === 'state.writeAttribute') {
        if (node.types?.attribute === 'age') throw new Error(`Particle node ${node.id}: age is a derived read-only attribute; use setLifetime`)
        const vector = ['position', 'velocity'].includes(node.types?.attribute ?? 'position')
        if (vector ? !Array.isArray(p.value) || p.value.length !== dimensions : typeof p.value !== 'number') throw new Error(`Particle node ${node.id}: attribute literal type mismatch`)
      }
      if (p.stops?.some((stop, index) => index > 0 && stop.t <= p.stops![index - 1].t)) throw new Error(`Particle node ${node.id}: curve stops must be strictly ordered`)
      parameters[node.id] = p
    }
    const combined = asset.topology.nodes.filter(node => node.kind === 'solve.integrate' && parameters[node.id].fieldCombine).map(node => node.id)
    const result = new ParticleGraphCompiler().compile(asset.topology, { flexibleDataStages: true, combinedAccelerationInputs: combined })
    if (!result.ok) throw new Error(result.diagnostics.map(d => `${d.nodeId ?? 'graph'}: ${d.message}`).join('; '))
    for (const required of ['state.initialize', 'solve.integrate', 'state.ageAndKill', 'output.particles']) {
      if (asset.topology.nodes.filter(node => node.kind === required).length !== 1) throw new Error(`Particle program requires exactly one ${required}`)
    }
    if (!asset.topology.nodes.some(node => node.kind.startsWith('source.'))) throw new Error('Particle program needs a source')
    const connected = new Set(asset.topology.nodes.filter(node => node.kind.startsWith('output.') || node.kind === 'event.spawn').map(node => node.id))
    for (const id of [...result.nodeOrder].reverse()) if (connected.has(id)) {
      asset.topology.links.filter(link => link.to.node === id).forEach(link => connected.add(link.from.node))
    }
    if (connected.size !== nodes.size) throw new Error('Particle program contains disconnected nodes; connect or remove them before execution')
    const input = (node: string, port: string) => asset.topology.links.find(link => link.to.node === node && link.to.port === port)
    for (const node of asset.topology.nodes) {
      const kind = node.kind, p = parameters[node.id]
      if ((kind.startsWith('state.') || kind.startsWith('select.') || kind.startsWith('solve.') || kind.startsWith('output.')) && !input(node.id, 'particles')) throw new Error(`Particle node ${node.id}: particles input is required`)
      if (p.helperId && (dimensions !== 2 || node.types?.windMode === 'targetVelocity' || input(node.id, 'acceleration')))
        throw new Error(`Particle node ${node.id}: a scene acceleration helper requires an unconnected 2D acceleration input`)
      if (['event.filter', 'event.spawn', 'solve.resolveCollision'].includes(kind) && !input(node.id, 'events')) throw new Error(`Particle node ${node.id}: events input is required`)
      if (p.shape === 'grid' && input(node.id, 'count')) throw new Error(`Particle node ${node.id}: Grid derives count from columns and rows. Disconnect count.`)
      if (kind === 'data.transform' && !input(node.id, 'value')) throw new Error(`Particle node ${node.id}: value input is required`)
      if (kind === 'state.writeAttribute' && !input(node.id, 'value') && !p.broadcast) throw new Error(`Particle node ${node.id}: literal attribute assignment needs explicit Broadcast`)
      if (dimensions === 2 && input(node.id, 'z')) throw new Error(`Particle node ${node.id}: explicit projection required for z`)
      if (kind === 'solve.integrate' && p.fieldCombine === 'sum') {
        const fields = asset.topology.links.filter(link => link.to.node === node.id && link.to.port === 'acceleration').map(link => nodes.get(link.from.node)!)
        if (fields.some(field => field.kind === 'field.drag' || field.kind === 'field.wind' && field.types?.windMode === 'targetVelocity')) throw new Error(`Particle node ${node.id}: damping requires explicit force-then-drag combination`)
      }
      if (kind === 'state.writeAttribute') {
        const mask = input(node.id, 'mask'), origin = mask && input(mask.from.node, 'particles')
        if (origin && canonicalJson(origin.from) !== canonicalJson(input(node.id, 'particles')!.from)) throw new Error(`Particle node ${node.id}: mask belongs to another particle-set version`)
      }
    }
    const colliderIds = new Set<string>()
    for (const collider of source.colliders) {
      if (colliderIds.has(collider.id)) throw new Error('Duplicate particle collider ID')
      colliderIds.add(collider.id)
      if (collider.sourceKind === 'helper' && dimensions !== 2) throw new Error('Scene physics helpers require 2D particle colliders')
      if (dimensions === 2 ? !['solid2d', 'outline2d'].includes(collider.profile) : !['plane3d', 'sphere3d', 'box3d'].includes(collider.profile)) throw new Error('Collider spatial profile mismatch')
      if (dimensions === 3 && (!collider.primitive || collider.primitive.halfExtents.some(n => n <= 0)
        || Math.abs(Math.hypot(...collider.primitive.normal) - 1) > 1e-7)) throw new Error('Invalid explicit 3D collider proxy')
    }
    for (const node of asset.topology.nodes) if (parameters[node.id].colliderIds?.some(id => !colliderIds.has(id))) throw new Error(`Particle node ${node.id}: missing collider binding`)
    const ticks = settings.stepHz * settings.durationSeconds
    if (!Number.isSafeInteger(ticks) || ticks < 1 || ticks > 36000) throw new Error('Particle duration must align to a bounded integer tick')
    const normalized: ParticleSimulationSource = { ...source, asset: { ...asset, parameters } }
    assertParticleProgramOwnership(normalized)
    const physical = particlePhysicsTopology(normalized)
    const graph = { ...physical, nodes: [...physical.nodes].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), links: [...physical.links].sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b), 'en')) }
    const hashParameters = Object.fromEntries(physical.nodes.map(({ id, kind }) => [id, kind === 'output.debug' ? {} : parameters[id]]))
    const hashSource = { ...normalized, asset: { ...normalized.asset, topology: graph, positions: {}, parameters: hashParameters } }
    return { source: normalized, nodeOrder: result.nodeOrder, dimensions,
      sourceHash: hashCanonicalRecords('particle-program-v1', [canonicalJson(hashSource)]) }
  }
}
