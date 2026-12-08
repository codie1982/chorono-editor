import type { GraphRect } from '@/components/graph/useGraphNavigation'
import { GAME_BEHAVIOR_ENTRIES, GAME_BEHAVIOR_NODE_LABELS } from '@/lib/game/behavior'
import { GAME_BEHAVIOR_DATA_NODE_LABELS, gameBehaviorDataPins } from '@/lib/game/behavior/dataPins'
import { gameBehaviorIKChainOptions, type GameBehaviorSocketSources } from './gameBehaviorSocketSources'
import { isGameBehaviorIKRead, type GameBehaviorDataNode, type GameBehaviorDataPort, type GameBehaviorEntry, type GameBehaviorGraph, type GameBehaviorNode } from '@/lib/game/behavior/types'

export const gameBehaviorEventLabels: Record<GameBehaviorEntry, string> = {
  interact: 'On Interact', enter: 'On Enter', exit: 'On Exit', doorOpened: 'On Door Opened', doorClosed: 'On Door Closed', overlap: 'While Overlapping',
  timelineEvent: 'On Timeline Event',
  hudCommand: 'On HUD Command',
}
/** The canvas exposes Actor events. Timeline events get individual routes in
 * Animation Events, while the Code Component owns the shared handler entry. */
export const gameBehaviorCanvasEntries = GAME_BEHAVIOR_ENTRIES.filter(entry => entry !== 'timelineEvent')

export type GameBehaviorVisualNode = GameBehaviorNode | GameBehaviorDataNode
export type GameBehaviorKind = GameBehaviorVisualNode['type']
export const gameBehaviorNodeLabels = { ...GAME_BEHAVIOR_NODE_LABELS, ...GAME_BEHAVIOR_DATA_NODE_LABELS }
export const gameBehaviorDataLabels = {
  point2d: 'Point (du)', distance: 'Distance (du)', boolean: 'Boolean', number: 'Number', option: 'Option', actor: 'Actor',
} as const
export type GameBehaviorPort =
  | { entry: GameBehaviorEntry }
  | { nodeId: string; field: 'next' | 'ifTrue' | 'ifFalse' }

export const gameBehaviorPortLabels = { next: 'Next', ifTrue: 'True', ifFalse: 'False' } as const
export const gameBehaviorEventCard: GraphRect = { x: 16, y: 16, width: 184, height: 38 + 27 * gameBehaviorCanvasEntries.length }
export const gameBehaviorInputY = 46

/** An output in the saved graph routes execution to at most one destination. */
export function gameBehaviorOutputs(node: GameBehaviorNode): readonly Extract<GameBehaviorPort, { nodeId: string }>[] {
  return node.type === 'branchSwitch' || node.type === 'branchDoorOpen' || node.type === 'branchCondition' || node.type === 'branchHudCommand'
    ? [{ nodeId: node.id, field: 'ifTrue' }, { nodeId: node.id, field: 'ifFalse' }]
    : [{ nodeId: node.id, field: 'next' }]
}

/** Read the target represented by one declared output port. */
export function gameBehaviorTarget(graph: GameBehaviorGraph, port: GameBehaviorPort): string | undefined {
  if ('entry' in port) return graph.entries[port.entry]
  const node = graph.nodes.find(candidate => candidate.id === port.nodeId)
  if (!node) return undefined
  if (node.type === 'branchSwitch' || node.type === 'branchDoorOpen' || node.type === 'branchCondition' || node.type === 'branchHudCommand') {
    return port.field === 'next' ? undefined : node[port.field]
  }
  return port.field === 'next' ? node.next : undefined
}

/** Derive a detached connection candidate. Compilation rejects cycles and any
 * invalid links before the editor publishes the candidate. */
export function connectGameBehavior(graph: GameBehaviorGraph, from: GameBehaviorPort, target?: string): GameBehaviorGraph {
  if (target !== undefined && !graph.nodes.some(node => node.id === target)) throw new Error('The target node is missing.')
  if (gameBehaviorTarget(graph, from) === target) return graph
  if ('entry' in from) {
    if ((from.entry === 'overlap' || from.entry === 'hudCommand') && target !== undefined) graph = upgradeGameBehaviorGraph(graph)
    const entries = { ...graph.entries }
    if (target === undefined) delete entries[from.entry]
    else entries[from.entry] = target
    return { ...graph, entries }
  }
  const node = graph.nodes.find(candidate => candidate.id === from.nodeId)
  if (!node || !gameBehaviorOutputs(node).some(port => port.field === from.field)) throw new Error('The output pin is missing.')
  if (from.field === 'ifTrue' && !target && (node.type === 'branchSwitch' || node.type === 'branchDoorOpen')) throw new Error('A condition needs a True target.')
  const next = { ...node, [from.field]: target }
  return { ...graph, nodes: graph.nodes.map(candidate => candidate.id === next.id ? next : candidate) }
}

/** Delete a node and its optional incoming links together. Redirect required
 * incoming ports before deletion so a connected condition stays valid. */
export function removeGameBehaviorNode(graph: GameBehaviorGraph, nodeId: string): GameBehaviorGraph {
  let next = graph
  for (const entry of GAME_BEHAVIOR_ENTRIES) {
    if (graph.entries[entry] === nodeId) next = connectGameBehavior(next, { entry })
  }
  for (const node of graph.nodes) {
    if (node.id === nodeId) continue
    for (const port of gameBehaviorOutputs(node)) {
      if (gameBehaviorTarget(graph, port) === nodeId) next = connectGameBehavior(next, port)
    }
  }
  const nodes = next.nodes.filter(node => node.id !== nodeId)
  return next.version === 1 ? { ...next, nodes } : {
    ...next, nodes, dataNodes: next.dataNodes.filter(node => node.id !== nodeId),
    ...(next.animationEvents && { animationEvents: next.animationEvents.filter(route => route.nodeId !== nodeId) }),
    dataLinks: next.dataLinks.filter(link => link.to.nodeId !== nodeId && link.from.nodeId !== nodeId),
  }
}

/** Create an operation with its authored defaults. Source sockets are picked in Properties. */
export function newGameBehaviorNode(id: string, kind: GameBehaviorKind, required: string): GameBehaviorVisualNode {
  switch (kind) {
    case 'branchSwitch': return { id, type: kind, ifTrue: required }
    case 'branchDoorOpen': return { id, type: kind, ifTrue: required }
    case 'hint': return { id, type: kind, text: '' }
    case 'moveDoor': return { id, type: kind, mode: 'openOnce', durationTicks: 48, openAngleDegrees: 90 }
    case 'setCollider': return { id, type: kind, enabled: false }
    case 'heal': return { id, type: kind, amount: 25 }
    case 'playSound': return { id, type: kind, assetId: required.trim() }
    case 'toggleSwitch': return { id, type: kind }
    case 'requestLevel': return { id, type: kind }
    case 'finishGame': return { id, type: kind, outcome: 'won' }
    case 'pauseGame':
    case 'setIKTarget':
    case 'clearIKTarget': return { id, type: kind }
    case 'branchCondition': return { id, type: kind, mode: 'rising' }
    case 'moveHinge': return { id, type: kind, mode: 'openOnce', durationTicks: 48 }
    case 'handPoint': return { id, type: kind, compositionId: '', layerId: '', x: 0, y: 0 }
    case 'gripPoint': return { id, type: kind, memberId: '', x: 0, y: 0 }
    case 'ikTipPosition':
    case 'ikTargetDistance':
    case 'ikTargetActive': return { id, type: kind }
    case 'distance2d': return { id, type: kind }
    case 'distanceConstant': return { id, type: kind, value: 24 }
    case 'atMost': return { id, type: kind }
    case 'booleanConstant': return { id, type: kind, value: true }
    case 'readParameter': return { id, type: kind, parameterId: '', compare: 'equal', value: null }
    case 'parameterValue': return { id, type: kind, parameterId: '', port: { type: 'boolean' } }
    case 'compareValue': return { id, type: kind, compare: 'equal', port: { type: 'number', unit: 'design units' } }
    case 'setGameData': return { id, type: kind, fieldId: '', operation: 'set', value: 0 }
    case 'emitHudEvent':
    case 'branchHudCommand': return { id, type: kind, portId: '' }
    case 'setParameter': return { id, type: kind, parameterId: '', value: null }
  }
}

/** Keep repeated operation labels distinct without making IDs part of the
 * canvas layout. Unknown saved operations remain selectable for diagnostics. */
export function gameBehaviorTitles(nodes: readonly GameBehaviorVisualNode[]): ReadonlyMap<string, string> {
  const totals = new Map<string, number>(), ordinals = new Map<string, number>()
  for (const node of nodes) totals.set(node.type, (totals.get(node.type) ?? 0) + 1)
  return new Map(nodes.map(node => {
    const ordinal = (ordinals.get(node.type) ?? 0) + 1
    ordinals.set(node.type, ordinal)
    const label = gameBehaviorNodeLabels[node.type] ?? 'Unknown operation'
    return [node.id, totals.get(node.type) === 1 ? label : `${label} ${ordinal}`]
  }))
}

/** Recognize pure data in the shared authoring registry. */
export function isGameBehaviorDataNode(node: GameBehaviorVisualNode): node is GameBehaviorDataNode {
  return Object.hasOwn(GAME_BEHAVIOR_DATA_NODE_LABELS, node.type)
}

/** Upgrade source only when an authored operation or event requires the new profile. */
export function upgradeGameBehaviorGraph(graph: GameBehaviorGraph): Extract<GameBehaviorGraph, { version: 2 }> {
  return graph.version === 2 ? graph : { ...graph, version: 2, dataNodes: [], dataLinks: [] }
}

/** A single input accepts one sender. Rewiring and disconnecting only replace that input's link. */
export function sameGameBehaviorDataPort(a: GameBehaviorDataPort, b: GameBehaviorDataPort): boolean {
  return a.nodeId === b.nodeId && a.pinId === b.pinId
}

/** Create a candidate link. The shared authoring validator owns type and cycle checks. */
export function connectGameBehaviorData(graph: GameBehaviorGraph, to: GameBehaviorDataPort, from?: GameBehaviorDataPort): GameBehaviorGraph {
  const link = graph.dataLinks?.find(item => sameGameBehaviorDataPort(item.to, to))
  if ((!link && !from) || (link && from && sameGameBehaviorDataPort(link.from, from))) return graph
  const upgraded = upgradeGameBehaviorGraph(graph)
  const dataLinks = upgraded.dataLinks.filter(item => !sameGameBehaviorDataPort(item.to, to))
  if (from) dataLinks.push({ from, to })
  return { ...upgraded, dataLinks }
}

/** Identify cards where an authored operand has a useful at-a-glance value. */
function hasDataCaption(node: GameBehaviorVisualNode): boolean {
  return isGameBehaviorIKRead(node) || node.type === 'handPoint' || node.type === 'gripPoint'
    || node.type === 'distanceConstant' || node.type === 'booleanConstant'
}

/** Show compact source names or constants while the Inspector holds the full value. */
export function gameBehaviorDataCaption(node: GameBehaviorDataNode, sockets: GameBehaviorSocketSources): string | undefined {
  if (isGameBehaviorIKRead(node)) {
    const chains = gameBehaviorIKChainOptions(sockets, node.actorId)
    const chain = node.chainId ? chains.find(item => item.id === node.chainId) : chains.length === 1 ? chains[0] : undefined
    return chain?.name ?? 'Choose an IK chain'
  }
  switch (node.type) {
    case 'handPoint': return sockets.hand.find(scene => scene.id === node.compositionId)?.layers
      .find(layer => layer.id === node.layerId)?.name ?? 'Choose a Hand layer'
    case 'gripPoint': return sockets.grip.find(member => member.id === node.memberId)?.name ?? 'Choose a Grip member'
    case 'distanceConstant': return `${node.value} du`
    case 'booleanConstant': return node.value ? 'True' : 'False'
    default: return undefined
  }
}

/** Compute the vertical pin row in the graph plane, below any execution ports or caption. */
export function gameBehaviorDataPinY(index: number, node: GameBehaviorVisualNode): number {
  const start = node.type === 'branchCondition' || node.type === 'setParameter' ? 100 : hasDataCaption(node) ? 55 : 36
  return start + index * 24
}

/** Lay out deduced graph columns from both execution and data dependencies.
 * Data operators use a separate band so their wires approach the condition
 * without hiding the event path. Positions are view state and never enter Undo. */
export function gameBehaviorLayout(graph: GameBehaviorGraph): ReadonlyMap<string, GraphRect> {
  const nodes = [...graph.nodes, ...(graph.dataNodes ?? [])]
  const ranks = new Map(nodes.map(node => [node.id, 0]))
  const pending = new Map(ranks)
  const links = new Map(nodes.map(node => [node.id, [] as string[]]))
  for (const node of graph.nodes) for (const port of gameBehaviorOutputs(node)) {
    const target = gameBehaviorTarget(graph, port)
    if (target !== undefined && links.has(target)) links.get(node.id)!.push(target)
  }
  for (const link of graph.dataLinks ?? []) {
    if (links.has(link.to.nodeId)) links.get(link.from.nodeId)?.push(link.to.nodeId)
  }
  for (const targets of Array.from(links.values())) {
    for (const id of targets) pending.set(id, pending.get(id)! + 1)
  }
  const ready = Array.from(pending).filter(([, degree]) => degree === 0).map(([id]) => id)
  for (const id of ready) {
    for (const target of links.get(id) ?? []) {
      const degree = pending.get(target)! - 1
      ranks.set(target, Math.max(ranks.get(target)!, ranks.get(id)! + 1))
      pending.set(target, degree)
      if (degree === 0) ready.push(target)
    }
  }
  const heights = new Map<number, number>()
  const layout = new Map<string, GraphRect>()
  const place = (node: GameBehaviorVisualNode, column: number, minimum: number) => {
    const y = Math.max(minimum, heights.get(column) ?? 0)
    const pins = gameBehaviorDataPins(node).length
    const data = isGameBehaviorDataNode(node)
    const height = data ? gameBehaviorDataPinY(pins, node) + 6 : 112 + pins * 24
    heights.set(column, y + height + 28)
    layout.set(node.id, { x: 246 + column * 228, y, width: data ? 190 : 178, height })
  }
  for (const node of graph.nodes) place(node, ranks.get(node.id) ?? 0, 16)
  for (const node of graph.dataNodes ?? []) place(node, ranks.get(node.id) ?? 0, gameBehaviorEventCard.height + 24)
  return layout
}
