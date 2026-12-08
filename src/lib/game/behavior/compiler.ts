import { isGameDataValue } from '../data/gameData'
import { isMotionGamePortAddress } from '../../animation/gameInterface'
import { isGameSourceId, isGameSourceName } from '../sourceValidation'
import { isGameParameterLiteral, isGameParameterValue } from '../parameters/validation'
import type { GameParameter, GameParameterValue } from '../parameters/types'
import { isGameIKTarget } from '../ik/types'
import { copyGameIKTarget } from '../ik/ikTargets'
import type { Level } from '../types'
import { GameBehaviorCompileError } from './compileError'
import { compileGameBehaviorData, gameBehaviorReachableData, isGameParameterPort, matchesGameParameterPort, validateReachableGameBehaviorData } from './dataPins'
import { GAME_BEHAVIOR_ENTRIES, GAME_BEHAVIOR_NODE_LIMIT, GAME_BEHAVIOR_OPCODES,
  gameBehaviorReachableInstructions, isGameBehaviorBranchInstruction,
  type GameBehaviorInstruction, type GameBehaviorProgram, type GameBehaviorProgramV1, type GameBehaviorTimelineRoute } from './program'
import type { GameBehaviorBinding, GameBehaviorConfiguration, GameBehaviorEntry, GameBehaviorGraph, GameBehaviorNode,
  GameParameterPort } from './types'

export { GameBehaviorCompileError } from './compileError'

const entryKinds = new Set<string>(GAME_BEHAVIOR_ENTRIES)
const maxBindings = 512

export interface BoundGameBehavior {
  readonly binding: GameBehaviorBinding
  readonly graph: GameBehaviorProgram
}

/** Stable scene references read by the compiler at admission and by Reload
 * from the admitted world's detached identity snapshot. */
export interface GameBehaviorBindingLevel {
  readonly entities: readonly (Pick<Level['entities'][number], 'id'> & Partial<Pick<Level['entities'][number], 'components'>>)[]
  readonly exits: readonly Pick<Level['exits'][number], 'id' | 'entityId'>[]
  readonly parameters?: ReadonlyMap<string, readonly { field: GameParameter; value: GameParameterValue; linked?: boolean }[]>
}

/** Validate an authored graph's operation signatures and links independently
 * of the scene instances that later supply its bindings. An incomplete data
 * input is legal while authoring, before Play/Build admission. */
export function assertGameBehaviorGraph(source: GameBehaviorGraph): void {
  lowerGraph(source, false)
}

/** Compile and bind the used graphs of one resolved Level. An optional cooked
 * catalog must have been verified against its graph sources by the package
 * loader. Every used graph needs a matching program, and its concrete Actor
 * references are checked for each binding. No authored objects are mutated.
 */
export function compileGameBehaviors(level: GameBehaviorBindingLevel, configuration: GameBehaviorConfiguration,
  programs?: ReadonlyMap<string, GameBehaviorProgram>): ReadonlyMap<string, BoundGameBehavior> {
  if (!Array.isArray(configuration.graphs) || !Array.isArray(configuration.bindings)
    || configuration.bindings.length > maxBindings) throw new Error('Invalid Game behavior configuration or binding budget.')
  if (configuration.graphs.some(graph => !graph || typeof graph.id !== 'string' || !graph.id)
    || configuration.bindings.some(binding => !binding || typeof binding.entityId !== 'string' || typeof binding.graphId !== 'string'
      || !isOptionalReference(binding.switchId) || !isOptionalReference(binding.exitId))) {
    throw new Error('Invalid Game behavior graph or binding ID.')
  }
  const byId = new Map(configuration.graphs.map(graph => [graph.id, graph] as const))
  if (byId.size !== configuration.graphs.length) throw new Error('Duplicate Game behavior graph IDs.')
  const entities = new Map(level.entities.map(entity => [entity.id, entity]))
  const exits = new Map(level.exits.map(exit => [exit.id, exit] as const))
  const artifacts = new Map<string, GameBehaviorProgram>()
  const bound = new Map<string, BoundGameBehavior>()
  for (const binding of configuration.bindings) {
    if (!entities.has(binding.entityId)) throw new Error(`Missing Game behavior entity: ${binding.entityId}.`)
    if (bound.has(binding.entityId)) throw new Error(`Duplicate Game behavior on entity: ${binding.entityId}.`)
    const source = byId.get(binding.graphId)
    if (!source) throw new Error(`Missing Game behavior graph: ${binding.graphId}.`)
    const graph = artifacts.get(source.id) ?? (programs ? programs.get(source.id) : compileGameBehaviorProgram(source))
    if (!graph || graph.id !== source.id || graph.version !== source.version) {
      throw new GameBehaviorCompileError(source.id, 'missing or incompatible cooked behavior program.')
    }
    artifacts.set(source.id, graph)
    const components = entities.get(binding.entityId)?.components
    const compositionId = components && (components.find(component => component.type === 'visual2d')?.compositionId ?? null)
    const addresses = graph.version === 2 || graph.animationEvents?.length
      ? gameBehaviorReachableInstructions(graph, compositionId) : graph.nodeIds.map((_, pc) => pc)
    const parameters = level.parameters?.get(binding.entityId)
    const checkParameter = (parameterId: string, value: GameParameterValue | undefined, nodeId: string, write: boolean,
      numeric = false, port?: GameParameterPort) => {
      const parameter = parameters?.find(item => item.field.id === boundGameParameterId(binding, parameterId))
      if (!parameter || (value !== undefined && !isGameParameterValue(parameter.field, value)) || (numeric && parameter.field.type !== 'number')
        || (port && !matchesGameParameterPort(port, parameter.field))
        || (write && (!parameter.field.writable || parameter.linked))
        || (parameter.field.type === 'actor' && typeof value === 'string' && !entities.has(boundGameActorLiteral(binding, value)))) {
        throw new GameBehaviorCompileError(graph.id, `incompatible Actor parameter ${parameterId} for ${binding.entityId}.`, nodeId, 'parameterId')
      }
    }
    for (const address of addresses) {
      const instruction = graph.instructions[address]
      if (instruction.type === 'setGameData' && configuration.gameData) {
        const field = configuration.gameData.field(instruction.fieldId)
        if (!field || field.type !== typeof instruction.value) {
          throw new GameBehaviorCompileError(graph.id, `Incompatible Game Data field ${instruction.fieldId}.`, graph.nodeIds[address], 'fieldId')
        }
      }
      if (instruction.type === 'setParameter' && level.parameters) {
        checkParameter(instruction.parameterId, instruction.input === undefined ? instruction.value : undefined, graph.nodeIds[address],
          true, false, instruction.port)
      }
      if (instruction.type === 'branchSwitch' && !entities.has(instruction.switchId ?? binding.switchId ?? '')) {
        throw new GameBehaviorCompileError(graph.id, `missing switch for ${binding.entityId}.`, graph.nodeIds[address], 'switchId')
      }
      if (instruction.type === 'requestLevel' && exits.get(instruction.exitId ?? binding.exitId ?? '')?.entityId !== binding.entityId) {
        throw new GameBehaviorCompileError(graph.id, `missing exit for ${binding.entityId}.`, graph.nodeIds[address], 'exitId')
      }
    }
    if (level.parameters && graph.version === 2) for (const address of gameBehaviorReachableData(graph, compositionId)) {
      const node = graph.dataNodes[address]
      if (node.type === 'readParameter') checkParameter(node.parameterId, node.value, graph.dataNodeIds[address], false, node.compare !== 'equal')
      if (node.type === 'parameterValue') checkParameter(node.parameterId, undefined, graph.dataNodeIds[address], false, false, node.port)
    }
    const ownBinding: GameBehaviorBinding = binding
    bound.set(binding.entityId, { binding: { ...ownBinding, ...(ownBinding.parameterBindings && {
      parameterBindings: ownBinding.parameterBindings.map(item => ({ ...item })),
    }), ...(ownBinding.parameterActorRemaps && {
      parameterActorRemaps: ownBinding.parameterActorRemaps.map(item => ({ ...item })),
    }) }, graph })
  }
  return bound
}

/** Resolve an optional Code Component input alias against the Actor's binding. */
export function boundGameParameterId(binding: GameBehaviorBinding, id: string): string {
  return binding.parameterBindings?.find(input => input.id === id)?.parameterId ?? id
}

/** Resolve an authored Actor ID against a concrete cloned instance. */
export function boundGameActorLiteral(binding: GameBehaviorBinding, id: string): string {
  return binding.parameterActorRemaps?.find(item => item.id === id)?.actorId ?? id
}

/** Lower saved source to its matching program without resolving scene or asset IDs.
 * Addresses follow UTF-16 lexicographic node ID order. Reordering authored
 * nodes or entry properties therefore produces identical executable data. */
export function compileGameBehaviorProgram(source: GameBehaviorGraph): GameBehaviorProgram {
  return lowerGraph(source, true)
}

/** Share structural validation between the editor's draft commands and
 * executable admission. Only admission requires all reachable data inputs. */
function lowerGraph(source: GameBehaviorGraph, complete: boolean): GameBehaviorProgram {
  if (!source || (source.version !== 1 && source.version !== 2) || typeof source.id !== 'string' || !source.id || !source.entries || Array.isArray(source.entries)
    || typeof source.entries !== 'object' || !Array.isArray(source.nodes) || source.nodes.length > GAME_BEHAVIOR_NODE_LIMIT) {
    throw new Error(`Invalid Game behavior graph: ${source?.id}.`)
  }
  const graphId = source.id
  if (source.code !== undefined && (source.version !== 2 || source.code?.version !== 1
    || typeof source.code.text !== 'string' || source.code.text.length > 24000)) {
    throw new GameBehaviorCompileError(graphId, 'invalid Code Component source.')
  }
  if (source.version === 1 && (source.dataNodes !== undefined || source.dataLinks !== undefined)) {
    throw new GameBehaviorCompileError(graphId, 'data nodes and links require graph version 2.')
  }
  const nodes = new Map<string, GameBehaviorNode>()
  for (const node of source.nodes as readonly GameBehaviorNode[]) {
    if (!node || typeof node.id !== 'string' || !node.id || nodes.has(node.id)
      || typeof node.type !== 'string' || !Object.hasOwn(GAME_BEHAVIOR_OPCODES, node.type)
      || (source.version === 1 && GAME_BEHAVIOR_OPCODES[node.type] >= GAME_BEHAVIOR_OPCODES.branchCondition)) {
      throw new GameBehaviorCompileError(source.id, 'invalid Game behavior operation or duplicate ID.',
        typeof node?.id === 'string' ? node.id : undefined)
    }
    nodes.set(node.id, node)
  }
  const nodeIds = Array.from(nodes.keys()).sort()
  const addresses = new Map(nodeIds.map((id, pc) => [id, pc] as const))
  for (const [entry, id] of Object.entries(source.entries)) {
    if (!entryKinds.has(entry) || (source.version === 1 && (entry === 'overlap' || entry === 'hudCommand')) || typeof id !== 'string' || !addresses.has(id)) {
      throw new GameBehaviorCompileError(source.id, `invalid behavior entry ${entry}.`, undefined, entry)
    }
  }
  const entries: Partial<Record<GameBehaviorEntry, number>> = {}
  for (const event of GAME_BEHAVIOR_ENTRIES) {
    if (Object.hasOwn(source.entries, event)) entries[event] = addresses.get(source.entries[event]!)
  }
  const animationEvents = lowerTimelineEventRoutes(source, addresses)
  const data = source.version === 2 ? compileGameBehaviorData(source, nodes) : undefined
  const instructions = nodeIds.map(id => lowerInstruction(source.id, nodes.get(id)!, addresses, data?.inputs.get(id)))
  assertAcyclic(source.id, instructions, nodeIds)
  if (!data) {
    // The version-one node gate above rejected every version-two opcode.
    return { version: 1, id: source.id, entries, instructions: instructions as GameBehaviorProgramV1['instructions'], nodeIds,
      ...(animationEvents?.length && { animationEvents }) }
  }
  const { dataNodes, dataNodeIds } = data
  const roots = complete ? gameBehaviorReachableInstructions({ entries, instructions, animationEvents }).flatMap(pc => {
    const instruction = instructions[pc]
    if (instruction.type === 'setGameData' && !instruction.fieldId) {
      throw new GameBehaviorCompileError(source.id, 'Choose a Game Data field.', nodeIds[pc], 'fieldId')
    }
    if ((instruction.type === 'emitHudEvent' || instruction.type === 'branchHudCommand') && !instruction.portId) {
      throw new GameBehaviorCompileError(source.id, 'Choose a published HUD port.', nodeIds[pc], 'portId')
    }
    if (instruction.type === 'setParameter') {
      if (!instruction.parameterId) throw new GameBehaviorCompileError(source.id, 'Choose an Actor parameter.', nodeIds[pc], 'parameterId')
      return instruction.input === undefined ? [] : [instruction.input]
    }
    if (instruction.type !== 'branchCondition') return []
    if (instruction.condition === undefined) throw new GameBehaviorCompileError(source.id, 'unconnected condition input.', nodeIds[pc], 'condition')
    return [instruction.condition]
  }) : []
  const reachableData = validateReachableGameBehaviorData(source.id, data, roots)
  return { version: 2, id: source.id, entries, instructions, nodeIds, dataNodes, dataNodeIds, reachableData,
    ...(animationEvents?.length && { animationEvents }) }
}

/** Detach and order route operands. Each selected source event has one known
 * target, even if that node has no incoming wire from an ordinary entry. */
function lowerTimelineEventRoutes(source: GameBehaviorGraph, addresses: ReadonlyMap<string, number>): GameBehaviorTimelineRoute[] | undefined {
  if (source.animationEvents === undefined) return undefined
  if (!Array.isArray(source.animationEvents) || source.animationEvents.length > GAME_BEHAVIOR_NODE_LIMIT) {
    throw new GameBehaviorCompileError(source.id, 'Invalid or too many Timeline Event bindings.')
  }
  const routes = new Map<string, GameBehaviorTimelineRoute>()
  for (const route of source.animationEvents) {
    if (!route || !isGameSourceId(route.compositionId) || !isGameSourceId(route.timelineId) || !isGameSourceId(route.eventId)) {
      throw new GameBehaviorCompileError(source.id, 'Choose a Timeline Event from the linked 2D source.')
    }
    const { compositionId, timelineId, eventId, nodeId } = route
    const target = addresses.get(nodeId)
    if (target === undefined) throw new GameBehaviorCompileError(source.id, `Timeline event ${eventId} needs a saved action node.`)
    const key = `${compositionId}/${timelineId}/${eventId}`
    if (routes.has(key)) throw new GameBehaviorCompileError(source.id, `Duplicate Timeline Event binding for ${key}.`, nodeId)
    routes.set(key, { compositionId, timelineId, eventId, target })
  }
  return Array.from(routes.keys()).sort().map(key => routes.get(key)!)
}

/** Check a late-bound operand's syntax without requiring an attached Actor. */
function isOptionalReference(id: unknown): id is string | undefined {
  return id === undefined || (typeof id === 'string' && id.length > 0)
}

/** Copy only recognized operands and check all branch targets before execution. */
function lowerInstruction(graphId: string, node: GameBehaviorNode, addresses: ReadonlyMap<string, number>,
  inputs?: ReadonlyMap<string, number>): GameBehaviorInstruction {
  const { type } = node
  const invalid = (pin?: string) => new GameBehaviorCompileError(graphId, `invalid ${type} arguments.`, node.id, pin)
  const address = (id: string | undefined, pin: string) => {
    if (id === undefined) return undefined
    if (typeof id !== 'string') throw invalid(pin)
    const pc = addresses.get(id)
    if (pc === undefined) throw new GameBehaviorCompileError(graphId, `missing behavior node ${id}.`, node.id, pin)
    return pc
  }
  if (type === 'branchSwitch' || type === 'branchDoorOpen') {
    if (typeof node.ifTrue !== 'string') throw invalid('ifTrue')
    const edges = { ifTrue: address(node.ifTrue, 'ifTrue')!, ifFalse: address(node.ifFalse, 'ifFalse') }
    if (type === 'branchDoorOpen') return { type, opcode: GAME_BEHAVIOR_OPCODES[type], ...edges }
    if (!isOptionalReference(node.switchId)) throw invalid('switchId')
    return { type, opcode: GAME_BEHAVIOR_OPCODES[type], ...edges, switchId: node.switchId }
  }
  if (type === 'branchCondition') {
    if (node.mode !== 'true' && node.mode !== 'rising') throw invalid('mode')
    return { type, opcode: GAME_BEHAVIOR_OPCODES[type], mode: node.mode, condition: inputs?.get('condition'),
      ifTrue: address(node.ifTrue, 'ifTrue'), ifFalse: address(node.ifFalse, 'ifFalse') }
  }
  if (type === 'branchHudCommand') {
    if (node.portId !== '' && !isMotionGamePortAddress(node.portId)) throw invalid('portId')
    return { type, opcode: GAME_BEHAVIOR_OPCODES[type], portId: node.portId, ifTrue: address(node.ifTrue, 'ifTrue'),
      ifFalse: address(node.ifFalse, 'ifFalse') }
  }
  const next = address(node.next, 'next')
  switch (type) {
    case 'emitHudEvent':
      if (node.portId !== '' && !isMotionGamePortAddress(node.portId)) throw invalid('portId')
      return { type, opcode: GAME_BEHAVIOR_OPCODES[type], portId: node.portId, next }
    case 'setGameData':
      if ((node.fieldId === '' || isGameSourceId(node.fieldId)) && isGameDataValue(node.value)
        && (node.operation === 'set' || node.operation === 'add' && typeof node.value === 'number')) {
        return { type, opcode: GAME_BEHAVIOR_OPCODES[type], fieldId: node.fieldId, operation: node.operation, value: node.value, next }
      }
      break
    case 'setParameter':
      if ((node.parameterId === '' || isGameSourceId(node.parameterId)) && isGameParameterLiteral(node.value)
        && (node.port === undefined || isGameParameterPort(node.port))) {
        const input = inputs?.get('value')
        return { type, opcode: GAME_BEHAVIOR_OPCODES[type], parameterId: node.parameterId, value: node.value, next,
          ...(node.port && { port: node.port }), ...(input !== undefined && { input }) }
      }
      break
    case 'toggleSwitch': return { type, opcode: GAME_BEHAVIOR_OPCODES[type], next }
    case 'moveDoor':
      if ((node.mode === 'openOnce' || node.mode === 'toggle') && Number.isSafeInteger(node.durationTicks)
        && node.durationTicks >= 0 && node.durationTicks <= 36000 && Number.isFinite(node.openAngleDegrees)) {
        const { mode, durationTicks, openAngleDegrees } = node
        return { type, opcode: GAME_BEHAVIOR_OPCODES[type], mode, durationTicks, openAngleDegrees, next }
      }
      break
    case 'moveHinge':
      if ((node.mode === 'openOnce' || node.mode === 'toggle') && Number.isSafeInteger(node.durationTicks)
        && node.durationTicks >= 0 && node.durationTicks <= 36000) {
        return { type, opcode: GAME_BEHAVIOR_OPCODES[type], mode: node.mode, durationTicks: node.durationTicks, next }
      }
      break
    case 'setCollider':
      if (typeof node.enabled === 'boolean') return { type, opcode: GAME_BEHAVIOR_OPCODES[type], enabled: node.enabled, next }
      break
    case 'heal':
      if (Number.isFinite(node.amount) && node.amount >= 0) return { type, opcode: GAME_BEHAVIOR_OPCODES[type], amount: node.amount, next }
      break
    case 'hint':
      if (typeof node.text === 'string' && node.text.length <= 1024) return { type, opcode: GAME_BEHAVIOR_OPCODES[type], text: node.text, next }
      break
    case 'playSound':
      if (typeof node.assetId === 'string' && node.assetId.length > 0) return { type, opcode: GAME_BEHAVIOR_OPCODES[type], assetId: node.assetId, next }
      break
    case 'requestLevel':
      if (isOptionalReference(node.exitId)) return { type, opcode: GAME_BEHAVIOR_OPCODES[type], exitId: node.exitId, next }
      break
    case 'setIKTarget':
    case 'clearIKTarget': {
      if (!isOptionalReference(node.actorId)) throw invalid('actorId')
      if (node.chainId !== undefined && !isGameSourceName(node.chainId)) throw invalid('chainId')
      const target = node.type === 'setIKTarget' ? node.target : undefined
      if (target !== undefined && !isGameIKTarget(target)) throw invalid('target')
      const actor = { next, ...(node.actorId && { actorId: node.actorId }), ...(node.chainId && { chainId: node.chainId }) }
      return type === 'setIKTarget'
        ? { ...actor, type, opcode: GAME_BEHAVIOR_OPCODES[type], ...(target && { target: copyGameIKTarget(target) }) }
        : { ...actor, type, opcode: GAME_BEHAVIOR_OPCODES[type] }
    }
    case 'pauseGame': return { type, opcode: GAME_BEHAVIOR_OPCODES[type], next }
    case 'finishGame':
      if (node.outcome === 'won' || node.outcome === 'lost') return { type, opcode: GAME_BEHAVIOR_OPCODES[type], outcome: node.outcome, next }
      throw invalid('outcome')
  }
  throw invalid()
}

/** Reject synchronous cycles even in disconnected cards. With at most 128
 * nodes, this depth-first walk visits each instruction and outgoing edge once. */
function assertAcyclic(graphId: string, instructions: readonly GameBehaviorInstruction[], nodeIds: readonly string[]): void {
  const visiting = new Set<number>()
  const completed = new Set<number>()
  const visit = (pc: number | undefined) => {
    if (pc === undefined || completed.has(pc)) return
    if (visiting.has(pc)) throw new GameBehaviorCompileError(graphId, 'behavior graph contains a synchronous cycle.', nodeIds[pc])
    visiting.add(pc)
    const instruction = instructions[pc]
    if (isGameBehaviorBranchInstruction(instruction)) {
      visit(instruction.ifTrue)
      visit(instruction.ifFalse)
    } else visit(instruction.next)
    visiting.delete(pc)
    completed.add(pc)
  }
  instructions.forEach((_, pc) => visit(pc))
}
