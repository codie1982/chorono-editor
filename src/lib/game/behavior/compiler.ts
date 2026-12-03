import type { Level } from '../types'
import type { GameBehaviorBinding, GameBehaviorConfiguration, GameBehaviorEntry, GameBehaviorGraph, GameBehaviorNode } from './types'

const entryKinds = new Set<string>(['interact', 'enter', 'exit', 'doorOpened', 'doorClosed'])
const nodeKinds = new Set<string>(['toggleSwitch', 'branchSwitch', 'moveDoor', 'setCollider', 'branchDoorOpen', 'hint', 'heal', 'playSound', 'requestLevel'])
const maxNodes = 128
const maxBindings = 512

interface CompiledGraph {
  readonly id: string
  readonly entries: Readonly<Partial<Record<GameBehaviorEntry, string>>>
  readonly nodes: ReadonlyMap<string, GameBehaviorNode>
}

export interface BoundGameBehavior {
  readonly binding: GameBehaviorBinding
  readonly graph: CompiledGraph
}

/** Validate an authored graph's operation signatures and links independently
 * of the scene instances that may later supply its switch and exit bindings. */
export function assertGameBehaviorGraph(source: GameBehaviorGraph): void {
  compileGraph(source)
}

/** Compile the used graphs of one resolved Level. Reject missing references,
 * duplicate IDs, cycles, unknown opcodes and nonserializable operation values
 * with graph/node context before runtime starts. No authored objects are mutated.
 */
export function compileGameBehaviors(level: Level, configuration: GameBehaviorConfiguration): ReadonlyMap<string, BoundGameBehavior> {
  if (!Array.isArray(configuration.graphs) || !Array.isArray(configuration.bindings)
    || configuration.bindings.length > maxBindings) throw new Error('Invalid Game behavior configuration or binding budget.')
  if (configuration.graphs.some(graph => !graph || typeof graph.id !== 'string' || !graph.id)
    || configuration.bindings.some(binding => !binding || typeof binding.entityId !== 'string' || typeof binding.graphId !== 'string')) {
    throw new Error('Invalid Game behavior graph or binding ID.')
  }
  const byId = new Map(configuration.graphs.map(graph => [graph.id, graph] as const))
  if (byId.size !== configuration.graphs.length) throw new Error('Duplicate Game behavior graph IDs.')
  const entities = new Set(level.entities.map(entity => entity.id))
  const exits = new Map(level.exits.map(exit => [exit.id, exit] as const))
  const artifacts = new Map<string, CompiledGraph>()
  const bound = new Map<string, BoundGameBehavior>()
  for (const binding of configuration.bindings) {
    if (!entities.has(binding.entityId)) throw new Error(`Missing Game behavior entity: ${binding.entityId}.`)
    if (bound.has(binding.entityId)) throw new Error(`Duplicate Game behavior on entity: ${binding.entityId}.`)
    const source = byId.get(binding.graphId)
    if (!source) throw new Error(`Missing Game behavior graph: ${binding.graphId}.`)
    const graph = artifacts.get(source.id) ?? compileGraph(source)
    artifacts.set(source.id, graph)
    graph.nodes.forEach(node => {
      if (node.type === 'branchSwitch' && !entities.has(node.switchId ?? binding.switchId ?? '')) {
        throw new Error(`${graph.id}/${node.id}: missing switch for ${binding.entityId}.`)
      }
      if (node.type === 'requestLevel' && exits.get(node.exitId ?? binding.exitId ?? '')?.entityId !== binding.entityId) {
        throw new Error(`${graph.id}/${node.id}: missing exit for ${binding.entityId}.`)
      }
    })
    bound.set(binding.entityId, { binding: { ...binding }, graph })
  }
  return bound
}

/** Validate a single graph's source and detach its executable fields. */
function compileGraph(source: GameBehaviorGraph): CompiledGraph {
  if (source.version !== 1 || !source.id || !source.entries || Array.isArray(source.entries)
    || typeof source.entries !== 'object' || !Array.isArray(source.nodes) || source.nodes.length > maxNodes) {
    throw new Error(`Invalid Game behavior graph: ${source.id}.`)
  }
  const nodes = new Map<string, GameBehaviorNode>()
  for (const node of source.nodes as readonly GameBehaviorNode[]) {
    if (!node || typeof node.id !== 'string' || !node.id || nodes.has(node.id) || !nodeKinds.has(node.type)) {
      throw new Error(`${source.id}/${node?.id}: invalid Game behavior operation or duplicate ID.`)
    }
    validateArguments(source.id, node)
    nodes.set(node.id, { ...node })
  }
  for (const [entry, id] of Object.entries(source.entries)) {
    if (!entryKinds.has(entry) || typeof id !== 'string' || !nodes.has(id)) {
      throw new Error(`${source.id}/${entry}: invalid behavior entry.`)
    }
  }
  const visiting = new Set<string>()
  const completed = new Set<string>()
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error(`${source.id}/${id}: behavior graph contains a synchronous cycle.`)
    if (completed.has(id)) return
    const node = nodes.get(id)
    if (!node) throw new Error(`${source.id}/${id}: missing behavior node.`)
    visiting.add(id)
    if (node.type === 'branchDoorOpen' || node.type === 'branchSwitch') {
      visit(node.ifTrue)
      if (node.ifFalse !== undefined) visit(node.ifFalse)
    } else if (node.next !== undefined) visit(node.next)
    visiting.delete(id)
    completed.add(id)
  }
  nodes.forEach((_, id) => visit(id))
  return { id: source.id, entries: { ...source.entries }, nodes }
}

/** Validate opcode-specific values before they can enter the command dispatcher. */
function validateArguments(graphId: string, node: GameBehaviorNode): void {
  let valid = true
  switch (node.type) {
    case 'moveDoor':
      valid = (node.mode === 'openOnce' || node.mode === 'toggle')
        && Number.isSafeInteger(node.durationTicks) && node.durationTicks >= 0 && node.durationTicks <= 36000
        && Number.isFinite(node.openAngleDegrees)
      break
    case 'branchSwitch':
    case 'branchDoorOpen':
      valid = typeof node.ifTrue === 'string'
      break
    case 'setCollider': valid = typeof node.enabled === 'boolean'; break
    case 'heal': valid = Number.isFinite(node.amount) && node.amount >= 0; break
    case 'hint': valid = typeof node.text === 'string' && node.text.length <= 1024; break
    case 'playSound': valid = typeof node.assetId === 'string' && node.assetId.length > 0; break
  }
  if (!valid) throw new Error(`${graphId}/${node.id}: invalid ${node.type} arguments.`)
}
