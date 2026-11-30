import { particleSimulationSourceSchema } from './ParticleProgramCompiler'
import Ajv from 'ajv'
import { particleGraphTopologySchema } from '../graph'
import type { ParticleGraphEdit } from './ParticleGraphEditing'

const id = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,96}$' }
const point = { type: 'object', required: ['x', 'y'], additionalProperties: false, properties: { x: { type: 'number', minimum: -1e6, maximum: 1e6 }, y: { type: 'number', minimum: -1e6, maximum: 1e6 } } }
const ids = { type: 'array', maxItems: 256, uniqueItems: true, items: id }
const endpoint = particleGraphTopologySchema.properties.links.items.properties.to
/** Shared UI/script/native transport contract for one atomic graph edit. Kernel-specific parameter values use the authoritative source validator after merging. */
export const particleGraphEditSchema = { oneOf: [
  ['add', { node: particleGraphTopologySchema.properties.nodes.items, position: point }, ['node', 'position']],
  ['remove', { ids }, ['ids']],
  ['connect', { link: particleGraphTopologySchema.properties.links.items, combine: { type: 'boolean' } }, ['link']],
  ['disconnect', { target: endpoint }, ['target']],
  ['parameters', { nodeId: id, patch: { type: 'object' } }, ['nodeId', 'patch']],
  ['types', { nodeId: id, types: { type: 'object' } }, ['nodeId', 'types']],
  ['move', { positions: { type: 'object', maxProperties: 256, additionalProperties: point } }, ['positions']],
  ['paste', { fragment: particleSimulationSourceSchema, ids, idMap: { type: 'object', maxProperties: 256, additionalProperties: id } }, ['fragment', 'ids', 'idMap']],
  ['copy', { ids, idMap: { type: 'object', maxProperties: 256, additionalProperties: id } }, ['ids', 'idMap']],
].map(([kind, properties, required]) => ({ type: 'object', additionalProperties: false,
  properties: { kind: { const: kind }, ...properties as object }, required: ['kind', ...required as string[]] })) }
const validate = new Ajv({ strict: false }).compile(particleGraphEditSchema)
/** Non-mutating bounded transport shape check; does not compile incomplete drafts. */
export function assertParticleGraphEdit(value: unknown): asserts value is ParticleGraphEdit {
  if (!validate(value)) throw new Error(`Invalid particle graph edit: ${validate.errors?.map(error => error.message).join('; ')}`)
}
