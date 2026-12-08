import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { GameBehaviorDebugger } from '../behavior/debugger'
import { gameBehaviorReferenceEngine, type GameBehaviorEngine } from '../behavior/engine'
import type { GameBehaviorGraph, GameBehaviorNode } from '../behavior/types'
import { createWasmGameBehaviorEngine } from '../behavior/wasm/engine'
import type { Level, SceneEntity } from '../types'
import { GameSession } from './GameSession'
import { replayGameTicks } from './replayGameTicks'

/** The player moves one design unit per tick inside both stationary sensors. */
function level(actorIds: readonly string[] = ['gate']): Level {
  const transform = { x: 20, y: 20, rotation: 0, scaleX: 1, scaleY: 1 }
  const player: SceneEntity = { id: 'player', name: 'Player', transform, components: [
    { id: 'body', type: 'boxCollider2d', width: 2, height: 2 }, { id: 'move', type: 'player2d', speed: 60 },
  ] }
  const gates: SceneEntity[] = actorIds.map(id => ({ id, name: id, transform, components: [
    { id: `sensor-${id}`, type: 'trigger2d', width: 20, height: 20, priority: 0 },
  ] }))
  return { id: 'courtyard', name: 'Courtyard', width: 100, height: 100, entities: [player, ...gates], spawns: [], exits: [] }
}

/** Share one source graph between all authored sensors in the fixture. */
function session(world: Level, graph: GameBehaviorGraph, engine = gameBehaviorReferenceEngine, audioAssetIds?: readonly string[]): GameSession {
  return new GameSession(world, { graphs: [graph],
    bindings: world.entities.slice(1).map(({ id }) => ({ entityId: id, graphId: graph.id,
      exitId: world.exits.find(exit => exit.entityId === id)?.id })),
  }, { engine, audioAssetIds })
}

const graphId = 'control'
const enterGraph: GameBehaviorGraph = { id: graphId, name: 'Control', version: 1, entries: { enter: 'toggle' }, nodes: [
  { id: 'toggle', type: 'toggleSwitch', next: 'hint' }, { id: 'hint', type: 'hint', text: 'Gate ready.' },
] }
const interactGraph: GameBehaviorGraph = { ...enterGraph, entries: { interact: 'toggle' } }

it('pauses both engines at the first matching Actor after all visits in a complete fixed tick', async () => {
  const world = level(['gate-a', 'gate-b'])
  const wasm = await createWasmGameBehaviorEngine(await readFile(new URL('../../../../public/game/chorono-behavior.wasm', import.meta.url)))
  const plain = session(world, enterGraph)
  plain.input.press('KeyD')
  const reference = plain.step()
  expect(reference.breakpoint).toBeUndefined()

  for (const engine of [gameBehaviorReferenceEngine, wasm]) {
    const active = session(world, enterGraph, engine)
    const debug = new GameBehaviorDebugger()
    debug.configure({ trace: true, breakpoints: [{ graphId, nodeId: 'toggle', entityId: 'gate-b' }] })
    active.setBehaviorDebugger(debug)
    active.input.press('KeyD')
    active.play()
    const result = active.advance(100)
    expect(active.isPaused).toBe(true)
    expect(result.tick).toBe(1)
    expect(result.alpha).toBe(1)
    expect(result.droppedMs).toBeCloseTo(100 - 1000 / 60)
    expect(result.actors).toEqual(reference.actors)
    expect(result.previousActors).toBe(result.actors)
    expect(result.events).toEqual(reference.events)
    expect(result.behaviorEvents).toEqual(reference.behaviorEvents)
    expect(result.breakpoint).toMatchObject({ tick: 1, graphId, entityId: 'gate-b', nodeId: 'toggle', invocation: 2,
      pc: 1, phase: 'behavior', outcome: 'committed' })
    expect(debug.snapshot().rows.map(row => [row.entityId, row.nodeId, row.invocation, row.outcome])).toEqual([
      ['gate-a', 'toggle', 1, 'committed'], ['gate-a', 'hint', 1, 'committed'],
      ['gate-b', 'toggle', 2, 'committed'], ['gate-b', 'hint', 2, 'committed'],
    ])
    expect(active.advance(500)).toBe(result)
    const stepped = active.step()
    expect(stepped).toMatchObject({ tick: 2, targetId: 'gate-a' })
    expect(stepped.actors[0].x).toBe(21)
    expect(stepped.breakpoint).toBeUndefined()
    active.stop()
    expect(debug.snapshot()).toEqual({ rows: [], dropped: 0 })
    expect(active.frame.tick).toBe(0)
  }
})

it.each(['step', 'play'] as const)('holds a committed level request through a breakpoint until %s', action => {
  const world = { ...level(), exits: [{ id: 'exit', entityId: 'gate', levelId: 'destination', spawnId: 'arrival' }] }
  const route = { ...enterGraph, entries: { enter: 'hint' }, nodes: [
    { id: 'hint', type: 'hint', text: 'At the threshold', next: 'request' }, { id: 'request', type: 'requestLevel' },
  ] } satisfies GameBehaviorGraph
  const active = session(world, route)
  const debug = new GameBehaviorDebugger()
  debug.configure({ trace: false, breakpoints: [{ graphId, nodeId: 'hint' }] })
  active.setBehaviorDebugger(debug)
  active.play()
  const frame = active.advance(100)
  expect(frame.breakpoint?.nodeId).toBe('hint')
  expect(frame.behaviorEvents.map(({ kind }) => kind)).toEqual(['hint', 'levelRequest'])
  expect(frame.levelRequest).toEqual({ tick: 1, entityId: 'gate', levelId: 'destination', spawnId: 'arrival' })
  expect(active.takeLevelRequest()).toBeUndefined()
  expect(active.frame.levelRequest).toBe(frame.levelRequest)
  expect(debug.snapshot().rows).toHaveLength(0)
  active[action]()
  expect(active.frame.tick).toBe(1)
  expect(active.frame.breakpoint).toBeUndefined()
  expect(active.takeLevelRequest()).toBe(frame.levelRequest)
})

it('holds an authored Pause behind a breakpoint, then releases it once before any next tick', () => {
  const graph: GameBehaviorGraph = { id: graphId, name: 'Pause at threshold', version: 2,
    entries: { enter: 'pause' }, nodes: [{ id: 'pause', type: 'pauseGame' }], dataNodes: [], dataLinks: [] }
  const active = session(level(), graph)
  const debug = new GameBehaviorDebugger()
  debug.configure({ trace: true, breakpoints: [{ graphId, nodeId: 'pause' }] })
  active.setBehaviorDebugger(debug)
  active.play()
  const hit = active.advance(100)
  expect(hit.breakpoint).toMatchObject({ tick: 1, outcome: 'committed' })
  expect(hit.behaviorEvents.map(({ kind }) => kind)).toEqual(['flowRequest'])
  expect(active.takeFlowRequest()).toBeUndefined()
  active.play()
  expect(active.advance(100).tick).toBe(1)
  expect(active.takeFlowRequest()).toEqual({ tick: 1, graphId, action: 'pause', nodeId: 'pause', entityId: 'gate' })
  expect(active.takeFlowRequest()).toBeUndefined()
  expect(active.advance(17).tick).toBe(2)
  active.stop()
  expect(active.takeFlowRequest()).toBeUndefined()
})

it('retains the authored Pause event in offline replay and still executes all fixed ticks', () => {
  const graph: GameBehaviorGraph = { id: graphId, name: 'Pause at threshold', version: 2,
    entries: { enter: 'pause' }, nodes: [{ id: 'pause', type: 'pauseGame' }], dataNodes: [], dataLinks: [] }
  const active = session(level(), graph)
  const { trace } = replayGameTicks(active, 40, [])
  expect(trace.flatMap(frame => frame.behaviorEvents)).toEqual([
    { action: 'pause', kind: 'flowRequest', tick: 1, graphId, entityId: 'gate', nodeId: 'pause' },
  ])
  expect(active.frame.tick).toBe(40)
  expect(active.frame.flowRequest).toBeUndefined()
  active.stop()
})

it('records exact discarded visits and does not publish any staged cue when an invocation fails', () => {
  const invalid = { ...interactGraph, entries: { interact: 'hint' }, nodes: [
    { id: 'hint', type: 'hint', text: 'Do not show', next: 'missing-collider' },
    { id: 'missing-collider', type: 'setCollider', enabled: true },
  ] } satisfies GameBehaviorGraph
  const active = session(level(), invalid)
  const debug = new GameBehaviorDebugger()
  debug.configure({ trace: true, breakpoints: [{ graphId, nodeId: 'hint' }] })
  active.setBehaviorDebugger(debug)
  active.input.pressInteract()
  active.play()
  const failed = active.advance(100)
  expect(failed.breakpoint).toMatchObject({ outcome: 'discarded', nodeId: 'hint', tick: 1 })
  expect(failed.behaviorEvents).toEqual([{ kind: 'fault', tick: 1, entityId: 'gate', graphId,
    nodeId: 'missing-collider', message: 'The entity has no supported solid collider.' }])
  const visits = debug.snapshot().rows
  expect(visits.map(({ outcome, nodeId }) => [outcome, nodeId])).toEqual([['discarded', 'hint'], ['discarded', 'missing-collider']])
  expect(visits[1].message).toBe('The entity has no supported solid collider.')
})

it('keeps a detached ring suffix with an accurate overflow count while stepping through armed nodes', () => {
  const active = session(level(), interactGraph)
  const debug = new GameBehaviorDebugger()
  debug.configure({ trace: true, breakpoints: [{ graphId, nodeId: 'toggle' }] })
  active.setBehaviorDebugger(debug)
  active.input.pressInteract()
  expect(active.step().breakpoint).toBeUndefined()
  const early = debug.snapshot()
  expect(debug.snapshot()).toBe(early)
  for (let tick = 2; tick <= 130; tick++) {
    active.input.pressInteract()
    expect(active.step().tick).toBe(tick)
  }
  const snapshot = debug.snapshot()
  expect(snapshot.dropped).toBe(4)
  expect(snapshot.rows).toHaveLength(256)
  expect(snapshot.rows[0]).toMatchObject({ tick: 3, nodeId: 'toggle' })
  expect(snapshot.rows[255]).toMatchObject({ tick: 130, nodeId: 'hint' })
  expect(early.rows.map(row => row.tick)).toEqual([1, 1])
  expect(Object.isFrozen(snapshot)).toBe(true)
  expect(Object.isFrozen(snapshot.rows)).toBe(true)
  expect(Object.isFrozen(snapshot.rows[0])).toBe(true)
})

it('atomically reloads the graph for its current Actor bindings and preserves live switch and revision state', () => {
  const previous = { ...enterGraph, entries: { enter: 'toggle', interact: 'condition' }, nodes: [
    { id: 'toggle', type: 'toggleSwitch' },
    { id: 'condition', type: 'branchSwitch', switchId: 'gate-a', ifTrue: 'hint' },
    { id: 'hint', type: 'hint', text: 'Old output' },
  ] } satisfies GameBehaviorGraph
  const current = session(level(['gate-a', 'gate-b']), previous)
  const debug = new GameBehaviorDebugger()
  debug.configure({ trace: true, breakpoints: [] })
  current.setBehaviorDebugger(debug)
  current.input.pressInteract()
  const first = current.step()
  expect(first.behaviorEvents).toEqual([
    { kind: 'switch', tick: 1, entityId: 'gate-a', value: true }, { kind: 'switch', tick: 1, entityId: 'gate-b', value: true },
    { kind: 'hint', tick: 1, entityId: 'gate-a', text: 'Old output' },
  ])
  const revisionBefore = current.behaviorGraphRevision(graphId)
  const invalidCandidate = { ...previous, nodes: previous.nodes.map((node): GameBehaviorNode =>
    node.type === 'branchSwitch' ? { ...node, switchId: 'missing' } : node) }
  expect(() => current.reloadBehaviorGraph(invalidCandidate)).toThrow(/control\/condition: missing switch/)
  expect(current.frame).toBe(first)
  expect(current.behaviorGraphRevision(graphId)).toBe(revisionBefore)
  const removeOwner = { ...previous, entries: { interact: 'condition' }, nodes: previous.nodes.filter(node => node.id !== 'toggle') }
  expect(() => current.reloadBehaviorGraph(removeOwner)).toThrow(/control\/toggle: Reload would remove/)

  const updated = { ...previous, nodes: previous.nodes.map((node): GameBehaviorNode =>
    node.type === 'hint' ? { ...node, text: 'New output' } : node) }
  expect(current.reloadBehaviorGraph(updated)).toEqual({ tick: 1, graphId, revision: current.behaviorGraphRevision(graphId) })
  expect(current.behaviorGraphRevision(graphId)).not.toBe(revisionBefore)
  current.input.pressInteract()
  expect(current.step().behaviorEvents).toEqual([{ kind: 'hint', tick: 2, entityId: 'gate-a', text: 'New output' }])
  expect(debug.snapshot().rows.map(row => row.revision)).toEqual([
    revisionBefore, revisionBefore, revisionBefore, revisionBefore, current.behaviorGraphRevision(graphId), current.behaviorGraphRevision(graphId),
  ])
  expect(previous.nodes[2]).toMatchObject({ text: 'Old output' })
  current.play()
  expect(() => current.reloadBehaviorGraph(updated)).toThrow(/Pause the running level/)
  current.stop()
  expect(() => current.reloadBehaviorGraph(updated)).toThrow(/Pause the running level/)
})

it('rejects newly unpinned audio and unprepared colliders before publishing the candidate', () => {
  const current = session(level(), interactGraph, gameBehaviorReferenceEngine, ['checked-sound'])
  const previous = current.behaviorGraphRevision(graphId)
  const sound: GameBehaviorGraph = { ...interactGraph, entries: { interact: 'sound' }, nodes: [
    { id: 'sound', type: 'playSound', assetId: 'missing-sound' },
  ] }
  expect(() => current.reloadBehaviorGraph(sound)).toThrow(/control\/sound: Audio asset missing-sound is not pinned/)
  const solid: GameBehaviorGraph = { ...sound, entries: { interact: 'solid' }, nodes: [
    { id: 'solid', type: 'setCollider', enabled: false },
  ] }
  expect(() => current.reloadBehaviorGraph(solid)).toThrow(/control\/solid: Actor gate has no supported solid collider/)
  expect(current.behaviorGraphRevision(graphId)).toBe(previous)
  current.reloadBehaviorGraph({ ...sound, nodes: [{ id: 'sound', type: 'playSound', assetId: 'checked-sound' }] })
  current.input.pressInteract()
  expect(current.step().behaviorEvents).toEqual([{ kind: 'sound', tick: 1, entityId: 'gate', assetId: 'checked-sound' }])
})

it('rejects an attempted replacement from inside a paused step and admits it after the tick', () => {
  const candidate = { ...interactGraph, entries: { interact: 'hint' }, nodes: [{ id: 'hint', type: 'hint', text: 'Next' }] } satisfies GameBehaviorGraph
  let attempted = false
  const engine: GameBehaviorEngine = { run(...invocation) {
    attempted = true
    expect(() => current.reloadBehaviorGraph(candidate)).toThrow(/tick boundary/)
    return gameBehaviorReferenceEngine.run(...invocation)
  } }
  const current = session(level(), interactGraph, engine)
  current.input.pressInteract()
  expect(current.step().behaviorEvents.map(event => event.kind)).toEqual(['switch', 'hint'])
  expect(attempted).toBe(true)
  expect(current.reloadBehaviorGraph({ ...candidate, nodes: [...candidate.nodes, interactGraph.nodes[0]] }).tick).toBe(1)
})

it('preserves an existing door motion during a compatible reload and rejects changes to its motion owner', () => {
  const door = { ...interactGraph, entries: { interact: 'move' }, nodes: [
    { id: 'move', type: 'moveDoor', mode: 'openOnce', durationTicks: 4, openAngleDegrees: 90, next: 'hint' },
    { id: 'hint', type: 'hint', text: 'Open' },
  ] } satisfies GameBehaviorGraph
  const current = session(level(), door)
  current.input.pressInteract()
  expect(current.step().actors[1].doorAngleDegrees).toBe(0)
  current.step()
  const half = current.step()
  expect(half.actors[1].doorAngleDegrees).toBe(45)
  const differentMotion = { ...door, nodes: [{ ...door.nodes[0], openAngleDegrees: 20 }, ...door.nodes.slice(1)] } as GameBehaviorGraph
  expect(() => current.reloadBehaviorGraph(differentMotion)).toThrow(/control\/move: Reload would change the motion settings/)
  current.reloadBehaviorGraph({ ...door, nodes: door.nodes.map(node => node.type === 'hint' ? { ...node, text: 'Changed' } : node) })
  expect(current.frame).toBe(half)
  current.step()
  expect(current.step().actors[1].doorAngleDegrees).toBe(90)
  expect(current.frame.behaviorEvents.filter(event => event.kind === 'doorOpened')).toHaveLength(1)
})
