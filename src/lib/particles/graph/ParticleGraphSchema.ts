import Ajv from 'ajv'
import { PARTICLE_NODE_KINDS, PARTICLE_NODE_TYPE_KEYS } from './ParticleNodeCatalog'
import type { ParticleGraphTopology } from './ParticleGraphTypes'

/** Draft topology budgets bound validation work, independently of live-particle/capture limits. */
export const PARTICLE_GRAPH_LIMITS = { nodes: 256, links: 2048 } as const
const identifier = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,96}$' }
const typeProperties = {
  unit: { enum: ['1', 'm', 's', 'm/s', 'm/s2', '1/s', 'particle/s'] },
  space: { enum: ['emitter', 'world'] },
  attribute: { enum: ['position', 'velocity', 'age', 'lifetime', 'size'] },
  windMode: { enum: ['acceleration', 'targetVelocity'] },
  sampling: { enum: ['uniform', 'particle'] },
  numeric: { enum: ['scalar', 'int'] },
}
const endpoint = {
  type: 'object', required: ['node', 'port'], additionalProperties: false,
  properties: { node: identifier, port: identifier },
}

/**
 * Non-mutating trust-boundary schema for draft topology JSON. Unknown versions,
 * node IDs/type options and oversized graphs fail rather than being coerced.
 * This schema intentionally has no kernel parameters, positions or scene binding.
 */
export const particleGraphTopologySchema = {
  type: 'object', required: ['version', 'spatialMode', 'nodes', 'links'], additionalProperties: false,
  properties: {
    version: { const: 1 }, spatialMode: { enum: ['plane2d', 'world3d'] },
    nodes: {
      type: 'array', maxItems: PARTICLE_GRAPH_LIMITS.nodes,
      items: { oneOf: PARTICLE_NODE_KINDS.map(kind => ({
        type: 'object', required: ['id', 'kind'], additionalProperties: false,
        properties: {
          id: identifier, kind: { const: kind },
          types: {
            type: 'object', additionalProperties: false,
            properties: Object.fromEntries((PARTICLE_NODE_TYPE_KEYS[kind] ?? []).map(key => [key, typeProperties[key]])),
          },
        },
      })) },
    },
    links: {
      type: 'array', maxItems: PARTICLE_GRAPH_LIMITS.links,
      items: {
        type: 'object', required: ['from', 'to'], additionalProperties: false,
        properties: { from: endpoint, to: endpoint },
      },
    },
  },
} as const

/** Shared validator has no coercion/default insertion; callers copy error text immediately. */
export const validateParticleGraphShape = new Ajv({ strict: false }).compile<ParticleGraphTopology>(particleGraphTopologySchema)
