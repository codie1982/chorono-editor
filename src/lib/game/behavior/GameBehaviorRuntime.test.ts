import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import type { GameComponent, Level, SceneEntity } from '../types'
import { GameSession } from '../runtime'
import { GameBehaviorDebugger } from './debugger'
import { GameBehaviorRuntime } from './GameBehaviorRuntime'
import { gameBehaviorReferenceEngine } from './engine'
import { createWasmGameBehaviorEngine } from './wasm/engine'
import { compileGameBehaviors, createValleyBehaviorGraphs, type GameBehaviorGraph } from '.'

const trigger = { id: 'sensor', type: 'trigger2d', width: 1, height: 10, priority: 0 } as const
const player = entity('player', 5, [
  { id: 'body', type: 'boxCollider2d', width: 2, height: 2 },
  { id: 'controller', type: 'player2d', speed: 1200 },
])

function entity(id: string, x: number, components: readonly GameComponent[]): SceneEntity {
  return { id, name: id, components, transform: { x, y: 10, rotation: 0, scaleX: 1, scaleY: 1 } }
}

function level(...entities: SceneEntity[]): Level {
  return { id: 'courtyard', name: 'Courtyard', width: 100, height: 100, entities, spawns: [], exits: [] }
}

describe('Game behavior runtime', () => {
  it('opens one gate, removes its collider, plays one cue and requests the occupied portal once', () => {
    const gateA = entity('doorA', 13.5, [
      { id: 'body', type: 'boxCollider2d', width: 1, height: 18 },
      { ...trigger, width: 12 },
    ])
    const gateB = entity('doorB', 40, gateA.components)
    const source = {
      ...level(player, gateA, gateB, entity('dialA', 2, [{ ...trigger, width: 2 }]), entity('dialB', 50, [trigger])),
      exits: [
        { id: 'bridgeWest', entityId: 'doorA', levelId: 'bridge', spawnId: 'west' },
        { id: 'bridgeEast', entityId: 'doorB', levelId: 'bridge', spawnId: 'east' },
      ],
    }
    const config = {
      graphs: createValleyBehaviorGraphs('openCue'),
      bindings: [
        { entityId: 'doorA', graphId: 'valley-door', switchId: 'dialA', exitId: 'bridgeWest' },
        { entityId: 'doorB', graphId: 'valley-door', switchId: 'dialB', exitId: 'bridgeEast' },
        { entityId: 'dialA', graphId: 'valley-dial' },
        { entityId: 'dialB', graphId: 'valley-dial' },
      ],
    }
    const before = structuredClone({ source, config })
    const session = new GameSession(source, config)
    session.input.press('KeyD')
    expect(session.step().targetId).toBe('doorA')
    session.input.release('KeyD')
    session.input.pressInteract()
    expect(session.step().behaviorEvents).toEqual([{ kind: 'hint', tick: 2, entityId: 'doorA', text: 'Turn the dial first.' }])
    session.input.press('KeyA')
    expect(session.step().targetId).toBe('dialA')
    session.input.release('KeyA')
    session.input.pressInteract()
    expect(session.step().behaviorEvents).toMatchObject([{ kind: 'switch', entityId: 'dialA', value: true }])
    session.input.press('KeyD')
    expect(session.step().targetId).toBe('doorA')
    session.input.release('KeyD')
    session.input.pressInteract()
    session.input.pressInteract()
    expect(session.step().behaviorEvents).toMatchObject([{ kind: 'doorStarted', entityId: 'doorA' }])
    for (let i = 0; i < 48; i++) session.step()
    expect(session.frame.actors.find(actor => actor.id === 'doorA')).toMatchObject({ doorProgress: 1, doorAngleDegrees: 90 })
    expect(session.frame.actors.find(actor => actor.id === 'doorB')?.doorAngleDegrees).toBeUndefined()
    expect(session.step().behaviorEvents.map(event => event.kind)).toEqual(['sound', 'levelRequest'])
    expect(session.frame.actors.find(actor => actor.id === 'doorA')?.collider).toBeUndefined()
    expect(session.takeLevelRequest()).toMatchObject({ entityId: 'doorA', levelId: 'bridge', spawnId: 'west' })
    expect(session.takeLevelRequest()).toBeUndefined()
    expect(session.step().behaviorEvents).toEqual([])
    session.stop()
    expect({ source, config }).toEqual(before)
  })

  it('yields to the level host at the requesting tick instead of continuing catch-up in the old world', () => {
    const source = {
      ...level(player, entity('portal', 5, [trigger])),
      exits: [{ id: 'go', entityId: 'portal', levelId: 'bridge', spawnId: 'west' }],
    }
    const session = new GameSession(source, {
      graphs: [{
        id: 'portal', name: 'Portal', version: 1, entries: { enter: 'exit' },
        nodes: [{ id: 'exit', type: 'requestLevel', exitId: 'go' }],
      }],
      bindings: [{ entityId: 'portal', graphId: 'portal' }],
    })
    session.play()
    const requested = session.advance(100)
    expect(requested).toMatchObject({ tick: 1, alpha: 1, levelRequest: { tick: 1, levelId: 'bridge' } })
    expect(requested.droppedMs).toBeCloseTo(5000 / 60)
    expect(session.advance(100).tick).toBe(1)
    session.takeLevelRequest()
    expect(session.advance(1000 / 60).tick).toBe(2)
  })

  it('reverses an authored toggle at 24/48 ticks without a pose jump or a stale open completion', () => {
    const graph: GameBehaviorGraph = {
      id: 'toggle', name: 'Toggle', version: 1,
      entries: { interact: 'move' },
      nodes: [{ id: 'move', type: 'moveDoor', mode: 'toggle', durationTicks: 48, openAngleDegrees: 100 }],
    }
    const session = new GameSession(level(player, entity('door', 5, [trigger])), {
      graphs: [graph], bindings: [{ entityId: 'door', graphId: graph.id }],
    })
    session.input.pressInteract()
    session.step()
    for (let i = 0; i < 24; i++) session.step()
    expect(session.frame.actors[1].doorAngleDegrees).toBe(50)
    session.input.pressInteract()
    expect(session.step().actors[1].doorAngleDegrees).toBe(50)
    for (let i = 0; i < 24; i++) session.step()
    expect(session.frame.actors[1].doorAngleDegrees).toBe(0)
    expect(session.frame.behaviorEvents).toMatchObject([{ kind: 'doorClosed', entityId: 'door', revision: 2 }])
  })

  it('commits at most one effective heal for duplicate contacts and leaves a full-health pickup available', () => {
    const source = level(player, entity('pickup', 5, [trigger]))
    const configuration = { graphs: createValleyBehaviorGraphs(), bindings: [{ entityId: 'pickup', graphId: 'valley-pickup' }] }
    const runtime = new GameBehaviorRuntime(source, { ...configuration, initialHealth: 85 })
    const event = { type: 'enter', actorId: 'player', targetId: 'pickup', tick: 1 } as const
    expect(runtime.tick(1, [event, event], new Set(['pickup']), () => undefined)).toEqual([
      { kind: 'heal', entityId: 'pickup', tick: 1, amount: 15, health: 100 },
    ])
    expect(runtime.isConsumed('pickup')).toBe(true)
    const fullSession = new GameSession(source, configuration)
    expect(fullSession.step().health).toBe(100)
    expect(fullSession.frame.actors[1].hidden).toBe(false)
  })

  it('rejects a cyclic graph and discards staged cues when a collider command fails', () => {
    const source = level(player, entity('dial', 5, [trigger]))
    const graph: GameBehaviorGraph = {
      id: 'test', name: 'Test', version: 1, entries: { interact: 'cue' },
      nodes: [{ id: 'cue', type: 'playSound', assetId: 'cue', next: 'collider' },
        { id: 'collider', type: 'setCollider', enabled: false }],
    }
    const bindings = [{ entityId: 'dial', graphId: 'test' }]
    expect(() => compileGameBehaviors(source, { bindings, graphs: [{ ...graph, nodes: [
      { id: 'cue', type: 'hint', text: 'Cycle', next: 'cue' },
    ] }] })).toThrow(/test\/cue.*cycle/)
    const session = new GameSession(source, { graphs: [graph], bindings })
    session.input.pressInteract()
    expect(session.step().behaviorEvents).toMatchObject([{ kind: 'fault', graphId: 'test', nodeId: 'collider' }])
  })

  it.each(['reference', 'WASM'] as const)('commits only the first successful Pause Game request in dispatch order (%s)', async engineKind => {
    const graph: GameBehaviorGraph = {
      id: 'pause-on-entry', name: 'Pause on entry', version: 2, entries: { enter: 'branch' },
      nodes: [
        { id: 'branch', type: 'branchCondition', mode: 'true', ifTrue: 'pause' },
        { id: 'pause', type: 'pauseGame', next: 'collider' },
        { id: 'collider', type: 'setCollider', enabled: false, next: 'cue' },
        { id: 'cue', type: 'hint', text: 'Invocation finished.' },
      ],
      dataNodes: [{ id: 'condition', type: 'booleanConstant', value: true }],
      dataLinks: [{ from: { nodeId: 'condition', pinId: 'result' }, to: { nodeId: 'branch', pinId: 'condition' } }],
    }
    const actorIds = ['faulted', 'first', 'second']
    const source = level(...actorIds.map(id => entity(id, 5, [trigger])))
    const bindings = actorIds.map(entityId => ({ entityId, graphId: graph.id }))
    const enter = (targetId: string) => ({ type: 'enter' as const, tick: 1, actorId: 'player', targetId })
    const request = { action: 'pause', tick: 1, entityId: 'first', graphId: graph.id, nodeId: 'pause' }
    const engine = engineKind === 'reference' ? gameBehaviorReferenceEngine
      : await createWasmGameBehaviorEngine(await readFile('public/game/chorono-behavior.wasm'))
    const runtime = new GameBehaviorRuntime(source, { graphs: [graph], bindings }, { engine })
    const reject = (entityId: string) => entityId === 'faulted' ? 'Collider change was rejected.' : undefined
    const debug = new GameBehaviorDebugger()
    debug.configure({ trace: true, breakpoints: [] })
    expect(runtime.tick(1, actorIds.map(enter), new Set(), reject, debug)).toEqual([
      { kind: 'fault', tick: 1, entityId: 'faulted', graphId: graph.id, nodeId: 'collider', message: 'Collider change was rejected.' },
      { kind: 'flowRequest', ...request },
      { kind: 'hint', tick: 1, entityId: 'first', text: 'Invocation finished.' },
      { kind: 'hint', tick: 1, entityId: 'second', text: 'Invocation finished.' },
    ])
    expect(debug.snapshot().rows.filter(row => row.nodeId === 'pause').map(row => [row.entityId, row.outcome]))
      .toEqual([['faulted', 'discarded'], ['first', 'committed'], ['second', 'committed']])
    expect(runtime.flowRequest).toEqual(request)
    expect(runtime.takeFlowRequest()).toEqual(request)
    expect(runtime.takeFlowRequest()).toBeUndefined()
  })

  it('bounds instructions across invocations and drops the effects of an incomplete invocation in both engines', async () => {
    const graph: GameBehaviorGraph = {
      id: 'guarded', name: 'Guarded', version: 1, entries: { enter: 'n000' },
      nodes: Array.from({ length: 100 }, (_, i) => ({ id: `n${String(i).padStart(3, '0')}`, type: 'hint', text: String(i),
        next: i < 99 ? `n${String(i + 1).padStart(3, '0')}` : undefined })),
    }
    const source = level(entity('sensor', 5, [trigger]))
    const configuration = { graphs: [graph], bindings: [{ entityId: 'sensor', graphId: graph.id }] }
    const enter = { type: 'enter', tick: 1, actorId: 'player', targetId: 'sensor' } as const
    const wasm = await createWasmGameBehaviorEngine(await readFile('public/game/chorono-behavior.wasm'))
    for (const engine of [gameBehaviorReferenceEngine, wasm]) {
      const runtime = new GameBehaviorRuntime(source, configuration, { engine })
      const events = runtime.tick(1, Array(42).fill(enter), new Set(), () => undefined)
      expect(events.filter(event => event.kind === 'hint')).toHaveLength(4000)
      expect(events.filter(event => event.kind === 'fault')).toEqual([{
        kind: 'fault', tick: 1, entityId: 'sensor', graphId: 'guarded', nodeId: 'n096', message: 'Game behavior instruction budget exceeded.',
      }])
      expect(runtime.tick(2, [{ ...enter, tick: 2 }], new Set(), () => undefined)).toHaveLength(100)
    }
  })
})
