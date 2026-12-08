import { expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { newStateMachine, newTrigger } from '../../defaults'
import { compileGameBehaviorProgram } from '../behavior/compiler'
import { GameBehaviorDebugger } from '../behavior/debugger'
import { gameBehaviorReferenceEngine } from '../behavior/engine'
import { createWasmGameBehaviorEngine } from '../behavior/wasm/engine'
import { createGameHandPoseSampler } from '../render/GameHandPoseSampler'
import { createGameLevelSession } from './createGameLevelSession'
import { gripCompositionId, makeGameGripFixture } from './__tests__/gameGripFixture'
import { replayGameTicks, type GameReplayEdge } from './replayGameTicks'

it('samples the animated IK hand at the exact threshold and completes an anchored 48-tick sweep only on the reached Actor', () => {
  const { project, member, scene } = makeGameGripFixture()
  const saved = JSON.stringify({ project, scene })
  const session = createGameLevelSession(project, 'level', {}, { engine: gameBehaviorReferenceEngine, createHandSampler: createGameHandPoseSampler, compositionSources: new Map([[gripCompositionId, scene]]) })
  const debug = new GameBehaviorDebugger()
  debug.configure({ breakpoints: [], trace: true })
  session.setBehaviorDebugger(debug)
  try {
    const fixedFrame = member(session.frame, 'first', 'frame')
    expect(session.step().behaviorEvents).toEqual([])
    expect(member(session.frame, 'first', 'leaf').rotation).toBe(0)
    expect(session.step().behaviorEvents).toEqual([{ tick: 2, entityId: 'first', kind: 'doorStarted', revision: 1 }])
    expect(debug.snapshot().rows).toContainEqual(expect.objectContaining({ tick: 2, entityId: 'first', graphId: 'reach-graph',
      nodeId: 'hinge-motion', entry: 'overlap', outcome: 'committed' }))
    for (let i = 0; i < 24; i++) expect(session.step().behaviorEvents).toEqual([])
    expect(session.frame.tick).toBe(26)
    const leaf = member(session.frame, 'first', 'leaf')
    expect(leaf.rotation).toBe(45)
    expect(leaf.x).toBeCloseTo(180 + 20 / Math.SQRT2)
    expect(leaf.y).toBeCloseTo(110 + 20 / Math.SQRT2)
    for (let i = 0; i < 23; i++) expect(session.step().behaviorEvents).toEqual([])
    expect(session.step().behaviorEvents).toEqual([{ tick: 50, entityId: 'first', kind: 'doorOpened', revision: 1 }])
    expect(member(session.frame, 'first', 'leaf')).toMatchObject({ x: 180, y: 130, rotation: 90 })
    expect(member(session.frame, 'first', 'handle')).toMatchObject({ x: 180, y: 146, rotation: 90 })
    expect(member(session.frame, 'first', 'frame')).toBe(fixedFrame)
    expect(member(session.frame, 'second', 'leaf')).toMatchObject({ x: 330, y: 110, rotation: 0 })
    session.input.pressInteract()
    expect(session.step().behaviorEvents).toEqual([])
    expect(JSON.stringify({ project, scene })).toBe(saved)
  } finally { session.stop() }
})

it('reverses a toggle at the sampled angle without restarting from the closed pose', () => {
  const { project, member, scene } = makeGameGripFixture({ mode: 'toggle' })
  const session = createGameLevelSession(project, 'level', {}, { engine: gameBehaviorReferenceEngine, createHandSampler: createGameHandPoseSampler, compositionSources: new Map([[gripCompositionId, scene]]) })
  try {
    for (let i = 0; i < 26; i++) session.step()
    expect(member(session.frame, 'first', 'leaf').rotation).toBe(45)
    session.input.pressInteract()
    expect(session.step().behaviorEvents).toEqual([{ tick: 27, entityId: 'first', kind: 'doorStarted', revision: 2 }])
    expect(member(session.frame, 'first', 'leaf').rotation).toBe(45)
    for (let i = 0; i < 24; i++) expect(session.step().behaviorEvents).toEqual([])
    expect(member(session.frame, 'first', 'leaf').rotation).toBe(22.5)
    for (let i = 0; i < 23; i++) expect(session.step().behaviorEvents).toEqual([])
    expect(session.step().behaviorEvents).toEqual([{ tick: 75, entityId: 'first', kind: 'doorClosed', revision: 2 }])
    expect(member(session.frame, 'first', 'leaf')).toMatchObject({ x: 200, y: 110, rotation: 0 })
  } finally { session.stop() }
})

it('reports a missing assembly socket at the authored graph node and pin during Play admission', () => {
  const { project, scene } = makeGameGripFixture({ gripMemberId: 'missing' })
  expect(() => createGameLevelSession(project, 'level', {}, { engine: gameBehaviorReferenceEngine, createHandSampler: createGameHandPoseSampler, compositionSources: new Map([[gripCompositionId, scene]]) }))
    .toThrow(expect.objectContaining({ graphId: 'reach-graph', nodeId: 'grip-socket', pinId: 'memberId' }))
})

it.each(['State Machine', 'Trigger'] as const)('reports unsupported %s playback on the Hand Point composition pin', owner => {
  const { project, scene } = makeGameGripFixture()
  const authored = owner === 'State Machine' ? { ...scene, stateMachines: [newStateMachine(scene.timelines[0].id)] }
    : { ...scene, triggers: [newTrigger()] }
  expect(() => createGameLevelSession(project, 'level', {}, { engine: gameBehaviorReferenceEngine, createHandSampler: createGameHandPoseSampler,
    compositionSources: new Map([[gripCompositionId, authored]]) }))
    .toThrow(expect.objectContaining({ graphId: 'reach-graph', nodeId: 'hand-socket', pinId: 'compositionId',
      message: expect.stringContaining('require the shared Game Animation Controller') }))
})

it('reports a moving physical Box at the bound hinge node before starting Play', () => {
  const { project, scene } = makeGameGripFixture()
  const level = project.levels[0]
  const incompatible = { ...project, levels: [{ ...level, entities: level.entities.map(actor =>
    actor.assemblyMember?.rootId === 'first' && actor.assemblyMember.memberId === 'leaf'
      ? { ...actor, components: [...actor.components, { id: 'moving-box', type: 'boxCollider2d' as const, width: 8, height: 8 }] } : actor) }] }
  expect(() => createGameLevelSession(incompatible, 'level', {}, { engine: gameBehaviorReferenceEngine, createHandSampler: createGameHandPoseSampler,
    compositionSources: new Map([[gripCompositionId, scene]]) }))
    .toThrow(expect.objectContaining({ graphId: 'reach-graph', nodeId: 'hinge-motion',
      message: expect.stringContaining('first/Leaf: a moving hinge member cannot own a planar collider') }))
})

it('breaks on the earlier Hand visit and reads the newly opened Grip in a later invocation of that tick', () => {
  const { project, graph, member, scene } = makeGameGripFixture({ durationTicks: 0 })
  const recheck: typeof graph = { ...graph, entries: { ...graph.entries, interact: 'recheck' }, nodes: [...graph.nodes,
    { id: 'recheck', type: 'branchCondition', mode: 'true', ifTrue: 'in-range' }, { id: 'in-range', type: 'hint', text: 'Grip is in range' }],
    dataLinks: [...graph.dataLinks, { from: { nodeId: 'within-range', pinId: 'result' }, to: { nodeId: 'recheck', pinId: 'condition' } }],
  }
  const session = createGameLevelSession({ ...project, behaviorGraphs: [recheck] }, 'level', {}, {
    engine: gameBehaviorReferenceEngine, createHandSampler: createGameHandPoseSampler, compositionSources: new Map([[gripCompositionId, scene]]),
  })
  const debug = new GameBehaviorDebugger()
  debug.configure({ trace: true, breakpoints: ['hand-socket', 'hinge-motion'].map(nodeId => ({ graphId: graph.id, nodeId })) })
  session.setBehaviorDebugger(debug)
  try {
    expect(session.step().tick).toBe(1)
    session.input.pressInteract()
    session.play()
    const opened = session.advance(1000 / 60)
    expect(opened.breakpoint).toMatchObject({ nodeId: 'hand-socket', entry: 'overlap', value: { x: 192, y: 110 } })
    expect(opened.behaviorEvents.map(event => event.kind)).toEqual(['doorStarted', 'doorOpened'])
    expect(member(opened, 'first', 'handle')).toMatchObject({ x: 180, y: 146 })
    const visits = debug.snapshot().rows.filter(row => row.tick === 2)
    expect(visits.filter(row => row.entry === 'overlap').map(row => row.nodeId)).toEqual([
      'reach-test', 'hand-socket', 'grip-socket', 'distance', 'reach-limit', 'within-range', 'hinge-motion',
    ])
    expect(visits.filter(row => row.nodeId === 'grip-socket').map(row => [row.entry, row.value])).toEqual([
      ['overlap', { x: 216, y: 110 }], ['interact', { x: 180, y: 146 }],
    ])
  } finally { session.stop() }
})

it('commits a zero-duration sweep and keeps the running graph when a reload breaks its socket binding', () => {
  const { project, graph, member, scene } = makeGameGripFixture({ durationTicks: 0 })
  const session = createGameLevelSession(project, 'level', {}, { engine: gameBehaviorReferenceEngine, createHandSampler: createGameHandPoseSampler, compositionSources: new Map([[gripCompositionId, scene]]) })
  try {
    expect(session.step().behaviorEvents).toEqual([])
    expect(session.step().behaviorEvents).toEqual([
      { tick: 2, entityId: 'first', kind: 'doorStarted', revision: 1 },
      { tick: 2, entityId: 'first', kind: 'doorOpened', revision: 1 },
    ])
    const open = session.frame
    expect(member(open, 'first', 'handle')).toMatchObject({ x: 180, y: 146, rotation: 90 })
    const revision = session.behaviorGraphRevision(graph.id)
    const candidate = { ...graph, dataNodes: graph.dataNodes.map(node => node.type === 'gripPoint' ? { ...node, memberId: 'missing' } : node) }
    expect(() => session.reloadBehaviorGraph(candidate)).toThrow(expect.objectContaining({ nodeId: 'grip-socket', pinId: 'memberId' }))
    const revisedDuration = { ...graph, nodes: graph.nodes.map(node => node.type === 'moveHinge' ? { ...node, durationTicks: 48 } : node) }
    expect(() => session.reloadBehaviorGraph(revisedDuration)).toThrow(expect.objectContaining({ nodeId: 'hinge-motion' }))
    expect(session.behaviorGraphRevision(graph.id)).toBe(revision)
    expect(session.frame).toBe(open)
    expect(session.step().behaviorEvents).toEqual([])
  } finally { session.stop() }
})

it('replays 600 ticks with matching ordered contacts, hinge events and poses in TypeScript and WASM', async () => {
  const { project, graph, member, scene } = makeGameGripFixture()
  const compositionSources = new Map([[gripCompositionId, scene]])
  const programs = new Map([[graph.id, compileGameBehaviorProgram(graph)]])
  const wasm = await createWasmGameBehaviorEngine(await readFile('public/game/chorono-behavior.wasm'))
  const sessions = [gameBehaviorReferenceEngine, wasm].map(engine => createGameLevelSession(project, 'level', {}, {
    engine, compositionSources, createHandSampler: createGameHandPoseSampler, ...(engine === wasm && { programs }),
  }))
  const recording: readonly GameReplayEdge[] = [
    { tick: 100, code: 'KeyD', type: 'press' }, { tick: 240, code: 'KeyD', type: 'release' },
  ]
  try {
    const [reference, portable] = sessions.map(session => replayGameTicks(session, 600, recording))
    expect(portable.trace).toEqual(reference.trace)
    expect(portable.session.frame).toEqual(reference.session.frame)
    expect(reference.trace.flatMap(item => item.behaviorEvents)).toEqual([
      { tick: 2, entityId: 'first', kind: 'doorStarted', revision: 1 },
      { tick: 50, entityId: 'first', kind: 'doorOpened', revision: 1 },
      { tick: 229, entityId: 'second', kind: 'doorStarted', revision: 1 },
      { tick: 277, entityId: 'second', kind: 'doorOpened', revision: 1 },
    ])
    const frame = reference.session.frame
    expect(frame).toMatchObject({ tick: 600, droppedMs: 0 })
    expect(frame.actors.find(actor => actor.isPlayer)).toMatchObject({ x: 290, y: 110 })
    expect(member(frame, 'first', 'handle')).toMatchObject({ x: 180, y: 146, rotation: 90 })
    expect(member(frame, 'second', 'handle')).toMatchObject({ x: 310, y: 146, rotation: 90 })
  } finally { sessions.forEach(session => session.stop()) }
})
