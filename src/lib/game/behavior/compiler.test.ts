import { expect, it } from 'vitest'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { assertGameProject } from '../validation'
import { compileGameBehaviorProgram, compileGameBehaviors, GameBehaviorCompileError } from './compiler'
import type { GameBehaviorGraph, GameBehaviorNode } from './types'

it('lowers a v1 graph into stable addresses and operands without retaining draft source data', () => {
  const hint = { id: 'z', type: 'hint' as const, text: 'Open', layout: { x: 50 } }
  const entries = { exit: 'z', interact: 'a' }
  const graph = { id: 'door', name: 'Door', version: 1, entries, nodes: [
    hint, { id: 'a', type: 'branchSwitch', switchId: 'dial', ifTrue: 'z' },
  ] } satisfies GameBehaviorGraph
  const program = compileGameBehaviorProgram(graph)
  expect(JSON.parse(JSON.stringify(program))).toEqual({
    id: 'door', version: 1, entries: { interact: 0, exit: 1 }, nodeIds: ['a', 'z'], instructions: [
      { type: 'branchSwitch', opcode: 2, ifTrue: 1, switchId: 'dial' }, { type: 'hint', opcode: 6, text: 'Open' },
    ],
  })
  const reordered = compileGameBehaviorProgram({
    ...graph, entries: { interact: 'a', exit: 'z' }, nodes: [...graph.nodes].reverse(),
  })
  expect(JSON.stringify(program)).toBe(JSON.stringify(reordered))
  hint.text = 'Changed'
  entries.interact = 'z'
  expect(program.entries.interact).toBe(0)
  expect(program.instructions[1]).toMatchObject({ text: 'Open' })
})

it('lowers a jump to address zero and diagnoses a missing target at the authored output pin', () => {
  const node = { id: 'z', type: 'branchDoorOpen', ifTrue: 'a' } satisfies GameBehaviorNode
  const graph = { id: 'door', name: 'Door', version: 1, entries: { interact: 'z' }, nodes: [
    node, { id: 'a', type: 'hint', text: 'Open' },
  ] } satisfies GameBehaviorGraph
  const program = compileGameBehaviorProgram(graph)
  expect(program.instructions[1]).toMatchObject({ ifTrue: 0 })
  node.ifTrue = 'missing'
  expect(() => compileGameBehaviorProgram(graph)).toThrow(expect.objectContaining({
    graphId: 'door', nodeId: 'z', pinId: 'ifTrue', message: 'door/z: missing behavior node missing.',
  }))
})

it('admits Pause Game in v2 and preserves its normal execution successor', () => {
  const source = { id: 'menu', name: 'Pause menu', entries: { interact: 'pause' }, nodes: [
    { id: 'pause', type: 'pauseGame', next: 'cue' }, { id: 'cue', type: 'hint', text: 'Paused' },
  ] } as const
  const program = compileGameBehaviorProgram({ ...source, version: 2, dataNodes: [], dataLinks: [] })
  expect(program.entries.interact).toBe(1)
  expect(program.instructions[1]).toEqual({ type: 'pauseGame', opcode: 12, next: 0 })
  expect(() => compileGameBehaviorProgram({ ...source, version: 1 }))
    .toThrow(expect.objectContaining({ graphId: 'menu', nodeId: 'pause' }))
})

it.each([
  { id: 'bad', type: 'setCollider', enabled: 'false' },
  { id: 'bad', type: 'requestLevel', exitId: 1 },
  { id: 'bad', type: 'branchSwitch', ifTrue: 'bad', switchId: null },
  { id: 'bad', type: 'moveDoor', mode: 'toggle', durationTicks: 1.5, openAngleDegrees: 90 },
  { id: 'bad', type: 'hint', text: 'Hint', next: {} },
])('rejects invalid $type operands before execution', node => {
  const graph = { id: 'door', name: 'Door', version: 1, entries: {}, nodes: [node] } as unknown as GameBehaviorGraph
  const compile = () => compileGameBehaviorProgram(graph)
  expect(compile).toThrow(GameBehaviorCompileError)
  expect(compile).toThrow(new RegExp(`door/bad: invalid ${node.type} arguments`))
})

it('rejects disconnected cycles in the authored graph', () => {
  const graph: GameBehaviorGraph = { id: 'door', name: 'Door', version: 1, entries: {}, nodes: [
    { id: 'a', type: 'hint', text: 'First', next: 'z' },
    { id: 'z', type: 'branchDoorOpen', ifTrue: 'a' },
  ] }
  expect(() => compileGameBehaviorProgram(graph)).toThrow(expect.objectContaining({
    graphId: 'door', nodeId: 'a', message: 'door/a: behavior graph contains a synchronous cycle.',
  }))
})

/** A minimal scene Actor identity for level-binding validation. */
function actor(id: string): SceneEntity {
  return { id, name: id, transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, components: [] }
}

it('reuses one program for two scene bindings and keeps an unresolved archive editable', () => {
  const graph: GameBehaviorGraph = { id: 'door', name: 'Door', version: 1, entries: { enter: 'switch' }, nodes: [
    { id: 'switch', type: 'branchSwitch', ifTrue: 'leave' }, { id: 'leave', type: 'requestLevel' },
  ] }
  const bindings = [
    { entityId: 'a', graphId: graph.id, switchId: 'dial-a', exitId: 'exit-a' },
    { entityId: 'b', graphId: graph.id, switchId: 'dial-b', exitId: 'exit-b' },
  ]
  const level: Level = { id: 'level', name: 'Level', width: 100, height: 100, spawns: [],
    entities: ['a', 'b', 'dial-a', 'dial-b'].map(actor), behaviors: bindings,
    exits: bindings.map(({ entityId, exitId }) => ({ id: exitId, entityId, levelId: 'next', spawnId: 'start' })),
  }
  const compile = () => compileGameBehaviors(level, { graphs: [graph], bindings })
  const bound = compile()
  const program = compileGameBehaviorProgram(graph)
  const cooked = () => compileGameBehaviors(level, { graphs: [graph], bindings }, new Map([[program.id, program]]))
  expect(bound.get('a')?.graph).toBe(bound.get('b')?.graph)
  expect(bound.get('a')?.binding).toEqual(bindings[0])
  expect(bound.get('a')?.binding).not.toBe(bindings[0])
  expect(cooked().get('a')?.graph).toBe(program)
  expect(() => compileGameBehaviors(level, { graphs: [graph], bindings }, new Map())).toThrow(/missing or incompatible cooked/)
  bindings[0].switchId = 'missing'
  const project: GameProjectSourceV1 = { version: 1, games: [], levels: [level], definitions: [], behaviorGraphs: [graph] }
  expect(() => assertGameProject(project)).not.toThrow()
  expect(() => compile()).toThrow(expect.objectContaining({ nodeId: 'switch', pinId: 'switchId' }))
  expect(cooked).toThrow(expect.objectContaining({ nodeId: 'switch', pinId: 'switchId' }))
  expect(bound.get('a')?.binding.switchId).toBe('dial-a')
  bindings[0].switchId = 'dial-a'
  bindings[0].exitId = 'exit-b'
  expect(() => compile()).toThrow(expect.objectContaining({ nodeId: 'leave', pinId: 'exitId' }))
})
