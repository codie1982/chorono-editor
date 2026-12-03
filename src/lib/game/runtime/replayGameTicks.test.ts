import { expect, it } from 'vitest'
import { createValleyBehaviorGraphs } from '../behavior'
import type { GameComponent, GameProjectSourceV1, Level, SceneEntity } from '../types'
import { replayGameTicks, type GameReplayEdge } from '.'
import { createGameLevelSession } from './createGameLevelSession'

function actor(id: string, x: number, components: readonly GameComponent[]): SceneEntity {
  return { id, name: id, transform: { x, y: 10, rotation: 0, scaleX: 1, scaleY: 1 }, components }
}

/** A normal source fixture uses one shared gate definition, separate bound
 * triggers and exits, and a second world with distinct west/east spawn points.
 */
function valleySource(): GameProjectSourceV1 {
  const trigger = { id: 'trigger', type: 'trigger2d', width: 2, height: 10, priority: 0 } as const
  const player = [
    { id: 'box', type: 'boxCollider2d', width: 2, height: 2 },
    { id: 'controller', type: 'player2d', speed: 1200 },
  ] as const
  const courtyard: Level = {
    id: 'courtyard', name: 'Courtyard', width: 100, height: 100, spawns: [],
    entities: [actor('playerA', 5, player), actor('dialA', 2, [trigger]), actor('dialB', 55, [trigger]),
      actor('pickup', 5, [trigger]), { ...actor('gateA', 13.5, []), definitionId: 'gate' },
      { ...actor('gateB', 40, []), definitionId: 'gate' }],
    exits: [
      { id: 'exitA', entityId: 'gateA', levelId: 'bridge', spawnId: 'west' },
      { id: 'exitB', entityId: 'gateB', levelId: 'bridge', spawnId: 'east' },
    ],
    behaviors: [
      { entityId: 'gateA', graphId: 'valley-door', switchId: 'dialA', exitId: 'exitA' },
      { entityId: 'gateB', graphId: 'valley-door', switchId: 'dialB', exitId: 'exitB' },
      { entityId: 'dialA', graphId: 'valley-dial' },
      { entityId: 'dialB', graphId: 'valley-dial' },
      { entityId: 'pickup', graphId: 'valley-pickup' },
    ],
  }
  const bridge: Level = {
    id: 'bridge', name: 'Bridge', width: 100, height: 100,
    entities: [actor('playerB', 80, player)],
    spawns: [{ id: 'west', name: 'West', x: 20, y: 10 }, { id: 'east', name: 'East', x: 80, y: 10 }],
    exits: [],
  }
  return {
    version: 1, games: [{ id: 'valley', name: 'Valley', levelIds: ['courtyard', 'bridge'], entryLevelId: 'courtyard' }],
    levels: [courtyard, bridge], behaviorGraphs: createValleyBehaviorGraphs('cue'),
    definitions: [{ id: 'gate', name: 'Gate', revision: 1, components: [
      { id: 'wall', type: 'boxCollider2d', width: 1, height: 20 }, { ...trigger, width: 12 },
    ] }],
  }
}

const recording: readonly GameReplayEdge[] = [
  { tick: 2, code: 'KeyA', type: 'press' },
  { tick: 3, code: 'KeyA', type: 'release' },
  { tick: 3, code: 'KeyE', type: 'press' }, { tick: 3, code: 'KeyE', type: 'release' },
  { tick: 4, code: 'KeyD', type: 'press' }, { tick: 5, code: 'KeyD', type: 'release' },
  { tick: 5, code: 'KeyE', type: 'press' }, { tick: 5, code: 'KeyE', type: 'release' },
  { tick: 100, code: 'KeyD', type: 'press' }, { tick: 101, code: 'KeyD', type: 'release' },
]

it('replays 600 render-independent ticks, passing through only the west gate with exact progress', () => {
  const source = valleySource()
  const clone = structuredClone(source)
  const priorConsumed = new Set<string>()
  const renderFree = () => replayGameTicks(createGameLevelSession(source, 'courtyard', { health: 85 }), 600, recording, (request, active) => {
    active.consumedEntityIds.forEach(id => priorConsumed.add(id))
    expect(active.frame.actors.find(actor => actor.id === 'gateB')?.doorProgress).toBeUndefined()
    return createGameLevelSession(source, request.levelId, {
      spawnId: request.spawnId, health: active.frame.health, consumed: Array.from(priorConsumed),
    })
  })
  const first = renderFree()
  const second = renderFree()
  expect(first.trace).toEqual(second.trace)
  expect(first.trace.flatMap(item => item.transition ? [item.transition] : [])).toEqual([
    { tick: 54, entityId: 'gateA', levelId: 'bridge', spawnId: 'west' },
  ])
  expect(first.trace.flatMap(item => item.behaviorEvents).filter(event => event.kind === 'sound')).toHaveLength(1)
  expect(first.session.frame).toMatchObject({
    tick: 546, droppedMs: 0, health: 100, actors: [{ id: 'playerB', x: 40, y: 10 }],
  })
  expect(first.session.consumedEntityIds).toEqual([])
  expect(Array.from(priorConsumed)).toEqual(['pickup'])
  expect(source).toEqual(clone)
  const restored = createGameLevelSession(source, 'courtyard', { health: 85, consumed: ['pickup', 'not-in-world'] })
  expect(restored.consumedEntityIds).toEqual(['pickup'])
  expect(restored.frame.actors.find(actor => actor.id === 'pickup')?.hidden).toBe(true)
  expect(restored.step().health).toBe(85)
})
