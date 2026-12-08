import { GameBehaviorCompileError } from './compileError'
import { isGameSourceId, isGameSourceName } from '../sourceValidation'
import { isGameParameterLiteral } from '../parameters/validation'
import { GAME_BEHAVIOR_NODE_LIMIT, gameBehaviorReachableInstructions, type GameBehaviorDataInstruction, type GameBehaviorProgramV2 } from './program'
import type { GameParameter } from '../parameters/types'
import { isGameBehaviorIKRead, type GameBehaviorDataNode, type GameBehaviorGraph, type GameBehaviorNode, type GameParameterPort } from './types'

export type GameBehaviorDataPinType = 'point2d' | 'distance' | GameParameterPort['type']

export interface GameBehaviorDataPin {
  readonly id: string
  readonly label: string
  readonly direction: 'input' | 'output'
  readonly type: GameBehaviorDataPinType
  readonly unit?: string
}

export const GAME_BEHAVIOR_DATA_NODE_LABELS = {
  handPoint: 'Hand point', gripPoint: 'Grip point', distance2d: 'Distance 2D',
  distanceConstant: 'Distance constant', atMost: 'At most', booleanConstant: 'Boolean constant', readParameter: 'Read Parameter',
  parameterValue: 'Parameter Value', compareValue: 'Compare Values',
  ikTipPosition: 'IK Tip Position', ikTargetDistance: 'IK Target Distance', ikTargetActive: 'IK Target Active',
} as const satisfies Record<GameBehaviorDataNode['type'], string>

const point = { id: 'point', label: 'Point', direction: 'output', type: 'point2d' } as const
const distance = { id: 'distance', label: 'Distance', direction: 'output', type: 'distance' } as const
const result = { id: 'result', label: 'Result', direction: 'output', type: 'boolean' } as const

/** Shared, stable type and direction contract for compiler and authoring UI. */
export const GAME_BEHAVIOR_DATA_PINS = {
  handPoint: [point], gripPoint: [point], distanceConstant: [distance], booleanConstant: [result], readParameter: [result],
  parameterValue: [], compareValue: [result],
  ikTipPosition: [{ ...point, label: 'World tip' }], ikTargetDistance: [distance], ikTargetActive: [{ ...result, label: 'Active' }],
  distance2d: [
    { id: 'from', label: 'From', direction: 'input', type: 'point2d' },
    { id: 'to', label: 'To', direction: 'input', type: 'point2d' },
    distance,
  ],
  atMost: [
    { id: 'value', label: 'Value', direction: 'input', type: 'distance' },
    { id: 'limit', label: 'Limit', direction: 'input', type: 'distance' },
    result,
  ],
  branchCondition: [{ id: 'condition', label: 'Condition', direction: 'input', type: 'boolean' }],
} as const satisfies Record<GameBehaviorDataNode['type'] | 'branchCondition', readonly GameBehaviorDataPin[]>

type GameBehaviorPinOwner = GameBehaviorDataNode['type'] | GameBehaviorNode['type']
const dataPinsByKind: Readonly<Partial<Record<GameBehaviorPinOwner, readonly GameBehaviorDataPin[]>>> = GAME_BEHAVIOR_DATA_PINS

/** Read data ports without exposing a shared mutable collection. Other
 * execution operations have no data inputs in the current profile. */
export function gameBehaviorDataPins(owner: GameBehaviorPinOwner | GameBehaviorDataNode | GameBehaviorNode): readonly GameBehaviorDataPin[] {
  const kind = typeof owner === 'string' ? owner : owner.type
  if (typeof owner !== 'string') {
    if (owner.type === 'parameterValue' && isGameParameterPort(owner.port)) return [parameterPin(owner.port, 'value', 'Value', 'output')]
    if (owner.type === 'setParameter' && owner.port && isGameParameterPort(owner.port)) return [parameterPin(owner.port, 'value', 'Value', 'input')]
    if (owner.type === 'compareValue' && isGameParameterPort(owner.port)) return [parameterPin(owner.port, 'left', 'Left', 'input'),
      parameterPin(owner.port, 'right', 'Right', 'input'), result]
  }
  return Object.hasOwn(dataPinsByKind, kind) ? dataPinsByKind[kind]! : []
}

/** Design-unit numbers share the existing distance contract. Other numeric
 * units stay explicit at the wire boundary, including unitless numbers. */
function parameterPin(port: GameParameterPort, id: string, label: string, direction: GameBehaviorDataPin['direction']): GameBehaviorDataPin {
  if (port.type === 'number' && port.unit === 'design units') return { ...distance, id, label, direction }
  return { id, label, direction, type: port.type, ...(port.type === 'number' && { unit: port.unit }) }
}

/** Check exact wire type and canonical unit. */
export function sameGameBehaviorPinType(output: Pick<GameBehaviorDataPin, 'type' | 'unit'>,
  input: Pick<GameBehaviorDataPin, 'type' | 'unit'>): boolean {
  return output.type === input.type && output.unit === input.unit
}

/** Preserve a field's type and numeric unit across source edits and reload. */
export function gameParameterPort(field: GameParameter): GameParameterPort {
  return field.type === 'number' ? { type: 'number', unit: field.unit } : { type: field.type }
}

/** Reject malformed authored wire metadata independently of Actor binding. */
export function isGameParameterPort(port: GameParameterPort): boolean {
  return !!port && (port.type === 'number' ? typeof port.unit === 'string' && port.unit.length <= 24
    : port.type === 'boolean' || port.type === 'option' || port.type === 'actor')
}

/** Check persisted type/unit against the live Actor definition revision. */
export function matchesGameParameterPort(port: GameParameterPort, field: GameParameter): boolean {
  return port.type === field.type && (port.type !== 'number' || field.type === 'number' && port.unit === field.unit)
}

interface DataTable {
  readonly dataNodes: readonly GameBehaviorDataInstruction[]
  readonly dataNodeIds: readonly string[]
  readonly inputs: ReadonlyMap<string, ReadonlyMap<string, number>>
}

/** Lower draft data wiring to a bounded address table. Validate pin directions,
 * exact types, single writers and the acyclic structure before an edit can be
 * saved. Empty inputs and unfinished socket references remain editable. */
export function compileGameBehaviorData(source: Extract<GameBehaviorGraph, { version: 2 }>,
  execNodes: ReadonlyMap<string, GameBehaviorNode>): DataTable {
  const { id: graphId } = source
  if (!Array.isArray(source.dataNodes) || !Array.isArray(source.dataLinks)
    || source.dataNodes.length + execNodes.size > GAME_BEHAVIOR_NODE_LIMIT
    || source.dataLinks.length > GAME_BEHAVIOR_NODE_LIMIT * 2) {
    throw new GameBehaviorCompileError(graphId, 'invalid behavior data graph or node budget.')
  }
  const nodes = new Map<string, GameBehaviorDataNode>()
  for (const node of source.dataNodes as readonly GameBehaviorDataNode[]) {
    if (!node || typeof node.id !== 'string' || !node.id || execNodes.has(node.id) || nodes.has(node.id)
      || typeof node.type !== 'string' || !Object.hasOwn(GAME_BEHAVIOR_DATA_NODE_LABELS, node.type)) {
      throw new GameBehaviorCompileError(graphId, 'invalid behavior data operation or duplicate ID.', node?.id)
    }
    nodes.set(node.id, node)
  }
  const dataNodeIds = Array.from(nodes.keys()).sort()
  const addresses = new Map(dataNodeIds.map((id, pc) => [id, pc] as const))
  const inputs = new Map<string, Map<string, number>>()
  for (const link of source.dataLinks) {
    const from = link?.from && nodes.get(link.from.nodeId)
    const to = link?.to && (nodes.get(link.to.nodeId) ?? execNodes.get(link.to.nodeId))
    if (!from || !to) throw new GameBehaviorCompileError(graphId, 'missing data link node.', link?.to?.nodeId, link?.to?.pinId)
    const output = gameBehaviorDataPins(from).find(pin => pin.direction === 'output' && pin.id === link.from.pinId)
    const input = gameBehaviorDataPins(to).find(pin => pin.direction === 'input' && pin.id === link.to.pinId)
    if (!output || !input) throw new GameBehaviorCompileError(graphId, 'unknown data pin or wrong data direction.', to.id, link.to.pinId)
    if (!sameGameBehaviorPinType(output, input)) throw new GameBehaviorCompileError(graphId,
      `data pin type ${output.unit || output.type} cannot feed ${input.unit || input.type}.`, to.id, input.id)
    const inlets = inputs.get(to.id) ?? new Map<string, number>()
    if (inlets.has(input.id)) throw new GameBehaviorCompileError(graphId, 'data input already has a producer.', to.id, input.id)
    inlets.set(input.id, addresses.get(from.id)!)
    inputs.set(to.id, inlets)
  }
  const dataNodes = dataNodeIds.map(id => lowerDataNode(graphId, nodes.get(id)!, inputs.get(id)))
  assertDataAcyclic(graphId, dataNodes, dataNodeIds)
  return { dataNodes, dataNodeIds, inputs }
}

/** Preserve only registered operands in the detached program. Socket identity
 * remains a string until resolved against real loaded Level resources. */
function lowerDataNode(graphId: string, node: GameBehaviorDataNode, inputs?: ReadonlyMap<string, number>): GameBehaviorDataInstruction {
  const { type } = node
  if (type === 'distance2d') return { type, from: inputs?.get('from'), to: inputs?.get('to') }
  if (type === 'atMost') return { type, value: inputs?.get('value'), limit: inputs?.get('limit') }
  if (type === 'distanceConstant' && Number.isFinite(node.value) && node.value >= 0) return { type, value: node.value }
  if (type === 'booleanConstant' && typeof node.value === 'boolean') return { type, value: node.value }
  if (isGameBehaviorIKRead(node)) {
    if (node.actorId !== undefined && !isGameSourceId(node.actorId)) throw new GameBehaviorCompileError(graphId, 'Invalid IK Actor ID.', node.id, 'actorId')
    if (node.chainId !== undefined && !isGameSourceName(node.chainId)) throw new GameBehaviorCompileError(graphId, 'Invalid IK Chain ID.', node.id, 'chainId')
    return { type: node.type, ...(node.actorId && { actorId: node.actorId }), ...(node.chainId && { chainId: node.chainId }) }
  }
  if (type === 'parameterValue' && isGameParameterPort(node.port) && (node.parameterId === '' || isGameSourceId(node.parameterId))) {
    return { type, parameterId: node.parameterId, port: node.port }
  }
  if (type === 'compareValue' && isGameParameterPort(node.port)
    && (node.compare === 'equal' || node.port.type === 'number' && (node.compare === 'atMost' || node.compare === 'atLeast'))) {
    return { type, port: node.port, compare: node.compare, left: inputs?.get('left'), right: inputs?.get('right') }
  }
  if (type === 'readParameter' && (node.parameterId === '' || isGameSourceId(node.parameterId))
    && (node.compare === 'equal' || node.compare === 'atMost' || node.compare === 'atLeast') && isGameParameterLiteral(node.value)) {
    return { type, parameterId: node.parameterId, compare: node.compare, value: node.value }
  }
  if (type === 'handPoint' && typeof node.compositionId === 'string' && typeof node.layerId === 'string'
    && Number.isFinite(node.x) && Number.isFinite(node.y)) {
    const { compositionId, layerId, x, y } = node
    return { type, compositionId, layerId, x, y }
  }
  if (type === 'gripPoint' && typeof node.memberId === 'string' && Number.isFinite(node.x) && Number.isFinite(node.y)) {
    const { memberId, x, y } = node
    return { type, memberId, x, y }
  }
  throw new GameBehaviorCompileError(graphId, `invalid ${type} data arguments.`, node.id)
}

/** Enumerate the input operands of a detached data operation. */
function dataDependencies(node: GameBehaviorDataInstruction): readonly (readonly [string, number | undefined])[] {
  if (node.type === 'distance2d') return [['from', node.from], ['to', node.to]]
  if (node.type === 'atMost') return [['value', node.value], ['limit', node.limit]]
  if (node.type === 'compareValue') return [['left', node.left], ['right', node.right]]
  return []
}

/** Check all stored data wiring, including disconnected drafts. */
function assertDataAcyclic(graphId: string, nodes: readonly GameBehaviorDataInstruction[], ids: readonly string[]): void {
  const active = new Set<number>()
  const visited = new Set<number>()
  const visit = (pc: number) => {
    if (visited.has(pc)) return
    if (active.has(pc)) throw new GameBehaviorCompileError(graphId, 'behavior graph contains a data cycle.', ids[pc])
    active.add(pc)
    dataDependencies(nodes[pc]).forEach(([, next]) => { if (next !== undefined) visit(next) })
    active.delete(pc)
    visited.add(pc)
  }
  nodes.forEach((_, pc) => visit(pc))
}

/** Check complete executable data inputs and return sorted active addresses.
 * Unused data remains editable and doesn't create Play/Build dependencies. */
export function validateReachableGameBehaviorData(graphId: string, table: Pick<DataTable, 'dataNodes' | 'dataNodeIds'>, roots: readonly number[]): readonly number[] {
  const reachable = new Set<number>()
  const visit = (pc: number) => {
    if (reachable.has(pc)) return
    reachable.add(pc)
    const node = table.dataNodes[pc]
    const required = (field: string) => new GameBehaviorCompileError(graphId, `unconnected or missing data input ${field}.`,
      table.dataNodeIds[pc], field)
    if (node.type === 'handPoint') {
      if (!node.compositionId) throw required('compositionId')
      if (!node.layerId) throw required('layerId')
    }
    if (node.type === 'gripPoint' && !node.memberId) throw required('memberId')
    if (node.type === 'parameterValue' && !node.parameterId) throw required('parameterId')
    dataDependencies(node).forEach(([field, next]) => {
      if (next === undefined) throw required(field)
      visit(next)
    })
  }
  roots.forEach(visit)
  return Array.from(reachable).sort((a, b) => a - b)
}

/** Filter already compiled data roots through the animation routes active for
 * a concrete Actor. The saved artifact still contains the full graph catalog. */
export function gameBehaviorReachableData(program: GameBehaviorProgramV2, compositionId?: string | null): readonly number[] {
  if (compositionId === undefined || !program.animationEvents?.length) return program.reachableData
  const roots = gameBehaviorReachableInstructions(program, compositionId).flatMap(address => {
    const instruction = program.instructions[address]
    if (instruction.type === 'branchCondition' && instruction.condition !== undefined) return [instruction.condition]
    if (instruction.type === 'setParameter' && instruction.input !== undefined) return [instruction.input]
    return []
  })
  return validateReachableGameBehaviorData(program.id, program, roots)
}
