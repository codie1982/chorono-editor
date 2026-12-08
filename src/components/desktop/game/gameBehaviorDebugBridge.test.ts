import { expect, it, vi } from 'vitest'
import { compileGameBehaviorProgram, GameBehaviorCompileError, type GameBehaviorGraph } from '@/lib/game/behavior'
import { GameBehaviorDebugger } from '@/lib/game/behavior/debugger'
import type { GameFrame } from '@/lib/game/runtime'
import { GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'

const graph: GameBehaviorGraph = { id: 'door', name: 'Door', version: 1, entries: { interact: 'hint' },
  nodes: [{ id: 'hint', type: 'hint', text: 'Ready' }] }
const frame: GameFrame = { width: 100, height: 100, tick: 0, profile: '2d', actors: [], previousActors: [],
  alpha: 1, droppedMs: 0, events: [], behaviorEvents: [] }

it('scopes instance breakpoints to their level and releases capture on world replacement', () => {
  const bridge = new GameBehaviorDebugBridge()
  bridge.setTrace(true)
  bridge.toggleBreakpoint({ graphId: graph.id, nodeId: 'hint', entityId: 'gate', levelId: 'courtyard' })
  const program = compileGameBehaviorProgram(graph)
  const visit = { entry: 'interact', tick: 1, entityId: 'gate', invocation: 0 } as const

  const bridgeLevel = new GameBehaviorDebugger()
  bridge.attach(bridgeLevel, 'bridge', frame, 'playing')
  bridgeLevel.record(program, visit, [0])
  expect(bridgeLevel.takeBreakpoint()).toBeUndefined()
  bridge.publish({ ...frame, tick: 1 }, 'playing')
  expect(bridge.getSnapshot()).toMatchObject({ worldGeneration: 1, rows: [{ entityId: 'gate', nodeId: 'hint' }] })

  const courtyard = new GameBehaviorDebugger()
  bridge.attach(courtyard, 'courtyard', frame, 'playing')
  expect(bridge.getSnapshot()).toMatchObject({ worldGeneration: 2, tick: 0, rows: [] })
  courtyard.record(program, visit, [0])
  const breakpoint = courtyard.takeBreakpoint()
  expect(breakpoint?.nodeId).toBe('hint')
  bridge.publish({ ...frame, tick: 1, breakpoint }, 'paused')
  expect(bridge.getSnapshot()).toMatchObject({ worldGeneration: 2, mode: 'paused', tick: 1, hit: { nodeId: 'hint' } })
  bridge.clear()
  expect(bridge.getSnapshot()).toMatchObject({ worldGeneration: 2, mode: 'stopped', traceEnabled: true,
    rows: [], breakpoints: [{ levelId: 'courtyard', entityId: 'gate' }] })
})

it('routes paused reload to the current owner and preserves node diagnostics on rejection', () => {
  const bridge = new GameBehaviorDebugBridge()
  const retired = vi.fn()
  const disconnect = bridge.connect({ reload: retired, transport: retired, revision: retired, releaseInput: retired })
  const transport = vi.fn()
  const releaseInput = vi.fn()
  bridge.connect({ transport, releaseInput, revision: () => 'running', reload: candidate => {
    if (!candidate.nodes.length) throw new GameBehaviorCompileError(candidate.id, 'Rejected candidate', 'hint')
    return { graphId: candidate.id, tick: 4, revision: 'new' }
  } })
  disconnect()
  bridge.attach(new GameBehaviorDebugger(), 'courtyard', { ...frame, tick: 4 }, 'paused')
  bridge.reload({ ...graph, nodes: [] })
  expect(bridge.getSnapshot().reload).toMatchObject({ kind: 'rejected', graphId: 'door', nodeId: 'hint' })
  bridge.reload(graph)
  expect(bridge.getSnapshot().reload).toEqual({ kind: 'applied', graphId: 'door', tick: 4, revision: 'new' })
  bridge.transport('step')
  bridge.releaseInput()
  expect(transport).toHaveBeenCalledWith('step')
  expect(releaseInput).toHaveBeenCalledOnce()
  expect(retired).not.toHaveBeenCalled()
})

it('retains one bounded animation trace for the current Level across repeated presentations', () => {
  const bridge = new GameBehaviorDebugBridge()
  bridge.attach(new GameBehaviorDebugger(), 'courtyard', frame, 'playing')
  for (let tick = 1; tick <= 130; tick++) {
    const committed: GameFrame = { ...frame, tick, animationEvents: [{ type: 'clipLooped', actorId: 'player', tick,
      stateId: 'idle', clipId: 'idle-clip', activation: 1, previousLoop: tick - 1, loop: tick, speed: 0, clipTimeMs: 0 }] }
    bridge.publish(committed, 'playing')
    bridge.publish(committed, 'paused')
  }
  const events = bridge.getSnapshot().animationEvents!
  expect(events).toHaveLength(128)
  expect(events.map(event => event.tick)).toEqual(Array.from({ length: 128 }, (_, index) => index + 3))
  bridge.attach(new GameBehaviorDebugger(), 'bridge', frame, 'playing')
  expect(bridge.getSnapshot().animationEvents).toBeUndefined()
})
