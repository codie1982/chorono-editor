import { expect, it } from 'vitest'
import { assertGameBehaviorGraph, compileGameBehaviorProgram } from './compiler'
import { gameBehaviorReachableInstructions } from './program'
import { assertBehaviorReloadCompatible } from './reloadBehavior'
import type { GameBehaviorDataLink, GameBehaviorGraph } from './types'

/** Connect a concrete output to its single consuming input. */
function link(from: string, output: string, to: string, input: string): GameBehaviorDataLink {
  return { from: { nodeId: from, pinId: output }, to: { nodeId: to, pinId: input } }
}

const graph = {
  version: 2, id: 'door', name: 'Door', entries: { overlap: 'branch' },
  nodes: [
    { id: 'move', type: 'moveHinge', mode: 'openOnce', durationTicks: 20 },
    { id: 'branch', type: 'branchCondition', mode: 'rising', ifTrue: 'move' },
  ],
  dataNodes: [
    { id: 'hand', type: 'handPoint', compositionId: 'player', layerId: 'right-hand', x: 2, y: 3 },
    { id: 'grip', type: 'gripPoint', memberId: 'handle', x: 4, y: 5 },
    { id: 'distance', type: 'distance2d' },
    { id: 'threshold', type: 'distanceConstant', value: 8 },
    { id: 'compare', type: 'atMost' },
    { id: 'unplaced', type: 'handPoint', compositionId: '', layerId: '', x: 0, y: 0 },
  ],
  dataLinks: [
    link('hand', 'point', 'distance', 'from'),
    link('grip', 'point', 'distance', 'to'),
    link('distance', 'distance', 'compare', 'value'),
    link('threshold', 'distance', 'compare', 'limit'),
    link('compare', 'result', 'branch', 'condition'),
  ],
} as const satisfies GameBehaviorGraph

it('lowers connected data to stable numeric operands and only admits reachable socket IDs', () => {
  const program = compileGameBehaviorProgram(graph)
  expect(program).toMatchObject({
    version: 2, entries: { overlap: 0 }, nodeIds: ['branch', 'move'],
    instructions: [
      { type: 'branchCondition', opcode: 10, mode: 'rising', condition: 0, ifTrue: 1 },
      { type: 'moveHinge', opcode: 11, mode: 'openOnce', durationTicks: 20 },
    ],
    dataNodeIds: ['compare', 'distance', 'grip', 'hand', 'threshold', 'unplaced'],
    dataNodes: [
      { type: 'atMost', value: 1, limit: 4 },
      { type: 'distance2d', from: 3, to: 2 },
      { type: 'gripPoint', memberId: 'handle', x: 4, y: 5 },
      { type: 'handPoint', compositionId: 'player', layerId: 'right-hand', x: 2, y: 3 },
      { type: 'distanceConstant', value: 8 },
      { type: 'handPoint', compositionId: '', layerId: '', x: 0, y: 0 },
    ],
    reachableData: [0, 1, 2, 3, 4],
  })
  expect(gameBehaviorReachableInstructions(program)).toEqual([0, 1])
  const reordered = compileGameBehaviorProgram({
    ...graph, nodes: [...graph.nodes].reverse(), dataNodes: [...graph.dataNodes].reverse(), dataLinks: [...graph.dataLinks].reverse(),
  })
  expect(JSON.stringify(program)).toBe(JSON.stringify(reordered))
})

it('preserves unfinished drafts and diagnoses a reachable missing data pin at the source', () => {
  const incomplete = { ...graph, dataLinks: graph.dataLinks.slice(1) }
  expect(() => assertGameBehaviorGraph(incomplete)).not.toThrow()
  expect(() => compileGameBehaviorProgram(incomplete)).toThrow(expect.objectContaining({ graphId: 'door', nodeId: 'distance', pinId: 'from' }))
  const disconnected = { ...incomplete, entries: {} }
  expect(compileGameBehaviorProgram(disconnected)).toMatchObject({ reachableData: [] })
  const noCondition = { ...graph, dataLinks: graph.dataLinks.slice(0, -1) }
  expect(() => assertGameBehaviorGraph(noCondition)).not.toThrow()
  expect(() => compileGameBehaviorProgram(noCondition)).toThrow(expect.objectContaining({ nodeId: 'branch', pinId: 'condition' }))
  const incompleteSocket = { ...graph, dataLinks: [link('unplaced', 'point', 'distance', 'from'), ...graph.dataLinks.slice(1)] }
  expect(() => assertGameBehaviorGraph(incompleteSocket)).not.toThrow()
  expect(() => compileGameBehaviorProgram(incompleteSocket)).toThrow(expect.objectContaining({ nodeId: 'unplaced', pinId: 'compositionId' }))
})

it.each([
  { edge: link('hand', 'point', 'compare', 'limit'), message: 'data pin type point2d cannot feed distance.' },
  { edge: link('distance', 'from', 'compare', 'limit'), message: 'unknown data pin or wrong data direction.' },
  { edge: link('missing', 'point', 'compare', 'limit'), message: 'missing data link node.' },
  { edge: link('distance', 'distance', 'compare', 'limit'), message: 'data input already has a producer.' },
])('rejects an invalid draft wire at its target for $message', ({ edge, message }) => {
  expect(() => assertGameBehaviorGraph({ ...graph, dataLinks: [...graph.dataLinks, edge] })).toThrow(expect.objectContaining({
    nodeId: 'compare', pinId: 'limit', message: `door/compare: ${message}`,
  }))
})

it('rejects v2 fields, operations and events in source claiming v1', () => {
  const legacy = { version: 1, id: 'door', name: 'Door', nodes: [], entries: {} } as const
  const mislabeled = { ...graph, version: 1 } as unknown as GameBehaviorGraph
  expect(() => assertGameBehaviorGraph(mislabeled)).toThrow('data nodes and links require graph version 2.')
  expect(() => assertGameBehaviorGraph({ ...legacy, nodes: graph.nodes })).toThrow('invalid Game behavior operation or duplicate ID.')
  expect(() => assertGameBehaviorGraph({ ...legacy, entries: { overlap: 'hint' }, nodes: [{ id: 'hint', type: 'hint', text: '' }] })).toThrow('invalid behavior entry overlap.')
})

it('preserves the reachable owner of a hinge with live progress during Reload', () => {
  const before = compileGameBehaviorProgram(graph)
  const actors = [{ entityId: 'door-a', switchOn: false, colliderDisabled: false, consumed: false, doorNodeId: 'move' }]
  const reload = (candidate: GameBehaviorGraph) =>
    assertBehaviorReloadCompatible(before, compileGameBehaviorProgram(candidate), actors, new Set(), () => true)
  expect(() => reload({ ...graph, name: 'Renamed door' })).not.toThrow()
  expect(() => reload({ ...graph, entries: {} })).toThrow(expect.objectContaining({ graphId: 'door', nodeId: 'move' }))
  expect(() => reload({ ...graph, nodes: [{ ...graph.nodes[0], durationTicks: 21 }, graph.nodes[1]] }))
    .toThrow('Reload would change the motion settings of a hinge with live progress.')
})
