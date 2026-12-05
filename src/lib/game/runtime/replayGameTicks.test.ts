import { expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { createValleyBehaviorGraphs } from '../behavior'
import { compileGameBehaviorProgram } from '../behavior/compiler'
import type { GameBehaviorExecutable } from '../behavior/engine'
import { createWasmGameBehaviorEngine } from '../behavior/wasm/engine'
import { DEFAULT_GAME_INPUT_MAP } from '../input/gameInputMap'
import { pollGamepad } from '../input/browserGamepad'
import type { GameComponent, GameProjectSourceV1, Level, SceneEntity } from '../types'
import { replayGameTicks, type GameActionRecordingV1, type GameActionTick, type GameReplayEdge, type GameReplayTrace, type GameSession } from '.'
import type { GameInput } from './GameInput'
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

/** Map named test inputs to the same controls through each real device path. */
function testDevice(device: 'keyboard' | 'gamepad' | 'touch', input: GameInput) {
  let axis = 0, button = false
  const poll = () => pollGamepad(input, { getGamepads: () => [{
    connected: true, mapping: 'standard', id: 'Standard test device', index: 0,
    axes: [axis, 0, 0, 0], buttons: [false, false, button].map(pressed => ({ pressed, touched: pressed, value: Number(pressed) })),
  }] })
  if (device === 'gamepad') poll()
  return (edge: GameReplayEdge) => {
    const pressed = edge.type === 'press'
    if (device === 'keyboard') {
      if (pressed) input.press(edge.code)
      else input.release(edge.code)
      return
    }
    if (edge.code === 'KeyE') {
      if (device === 'touch' && pressed) input.touchInteract()
      else if (device === 'gamepad') button = pressed
    } else {
      axis = pressed ? edge.code === 'KeyA' ? -1 : 1 : 0
      if (device === 'touch') input.setTouchMove(axis, 0)
    }
    if (device === 'gamepad') poll()
  }
}

/** Play one authored Level path from controlled device events or an already
 * captured logical stream. Presentation may complete multiple steps before
 * the host sees the frame. The recorder takes every completed tick. */
function playActionRecording(device: 'keyboard' | 'gamepad' | 'touch', captured?: {
  readonly recording: GameActionRecordingV1; readonly presentationHz: number
}) {
  const source = valleySource()
  const frames: GameActionTick[] = []
  const consumed = new Set<string>()
  const open = (levelId: string, spawnId?: string, health = 85) => {
    const world = createGameLevelSession(source, levelId, { spawnId, health, consumed: Array.from(consumed) }, undefined, DEFAULT_GAME_INPUT_MAP)
    world.setInputRecorder(frame => frames.push(frame))
    if (captured) world.play()
    return world
  }
  let active = open('courtyard'), dispatch = testDevice(device, active.input)
  let edgeIndex = 0
  const transitions: NonNullable<GameReplayTrace['transition']>[] = []
  const events: GameReplayTrace['events'][number][] = []
  const behaviorEvents: GameReplayTrace['behaviorEvents'][number][] = []
  for (let presentation = 0; presentation < 1800 && frames.length < 600; presentation++) {
    const next = frames.length + 1
    while (!captured && recording[edgeIndex]?.tick === next) dispatch(recording[edgeIndex++])
    const frame = captured ? active.advance(1000 / captured.presentationHz, () => captured.recording.ticks[frames.length]) : active.step()
    events.push(...frame.events)
    behaviorEvents.push(...frame.behaviorEvents)
    if (frame.levelRequest) {
      transitions.push(frame.levelRequest)
      const { levelId, spawnId } = frame.levelRequest
      active.consumedEntityIds.forEach(id => consumed.add(id))
      active.stop()
      active = open(levelId, spawnId, frame.health)
      dispatch = testDevice(device, active.input)
    }
  }
  expect(frames).toHaveLength(600)
  const final = { tick: active.frame.tick, health: active.frame.health, actors: active.frame.actors }
  active.stop()
  return { frames, transitions, events, behaviorEvents, final }
}

it('replays 600 ticks with reference and packaged WASM, passing through the same west gate', async () => {
  const source = valleySource()
  const clone = structuredClone(source)
  const priorConsumed = new Set<string>()
  const programs = new Map(source.behaviorGraphs?.map(graph => [graph.id, compileGameBehaviorProgram(graph)] as const))
  const engine = await createWasmGameBehaviorEngine(await readFile('public/game/chorono-behavior.wasm'))
  const renderFree = (execution?: GameBehaviorExecutable) => replayGameTicks(
    createGameLevelSession(source, 'courtyard', { health: 85 }, execution), 600, recording, (request, active) => {
    active.consumedEntityIds.forEach(id => priorConsumed.add(id))
    expect(active.frame.actors.find(actor => actor.id === 'gateB')?.doorProgress).toBeUndefined()
    return createGameLevelSession(source, request.levelId, {
      spawnId: request.spawnId, health: active.frame.health, consumed: Array.from(priorConsumed),
    }, execution)
  })
  const first = renderFree()
  const second = renderFree({ engine, programs })
  expect(first.trace).toEqual(second.trace)
  expect(first.session.frame).toEqual(second.session.frame)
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

it('plays authored physical codes through the pinned action map and keeps replay on fixed ticks', () => {
  const source = valleySource()
  const input = { ...DEFAULT_GAME_INPUT_MAP, keyboard: { 'move-left': ['KeyF'], pause: ['Escape'] } } as const
  const edges = [
    { tick: 1, code: 'KeyF', type: 'press' }, { tick: 2, code: 'KeyF', type: 'release' },
    { tick: 2, code: 'Escape', type: 'press' },
  ] as const
  const authored = createGameLevelSession(source, 'bridge', {}, undefined, input)
  const result = replayGameTicks(authored, 2, edges)
  expect(result.session.frame).toMatchObject({ tick: 2, actors: [{ id: 'playerB', x: 60, y: 10 }] })
  expect(result.session.input.takePause()).toBe(false)
  expect(() => replayGameTicks(createGameLevelSession(source, 'bridge'), 2, edges)).toThrow('Invalid tick or action')
})

it('captures the same 600 gameplay ticks from keyboard, standard gamepad and touch and replays them at 30/60/120 Hz', async () => {
  const keyboard = playActionRecording('keyboard')
  expect(playActionRecording('gamepad')).toEqual(keyboard)
  expect(playActionRecording('touch')).toEqual(keyboard)
  expect(keyboard.frames).toHaveLength(600)
  expect(keyboard.frames[53].tick).toBe(54)
  expect(keyboard.frames[54].tick).toBe(1)
  expect(keyboard.transitions).toEqual([{ tick: 54, entityId: 'gateA', levelId: 'bridge', spawnId: 'west' }])
  expect(keyboard.final).toMatchObject({ tick: 546, health: 100, actors: [{ x: 40, y: 10 }] })
  const recorded: GameActionRecordingV1 = JSON.parse(JSON.stringify({ version: 1, ticks: keyboard.frames }))
  for (const presentationHz of [30, 60, 120]) {
    expect(playActionRecording('keyboard', { recording: recorded, presentationHz })).toEqual(keyboard)
  }

  const source = valleySource()
  const engine = await createWasmGameBehaviorEngine(await readFile('public/game/chorono-behavior.wasm'))
  const programs = new Map(source.behaviorGraphs?.map(graph => [graph.id, compileGameBehaviorProgram(graph)] as const))
  const executable = { engine, programs }
  const result = replayGameTicks(createGameLevelSession(source, 'courtyard', { health: 85 }, executable), 600, recorded,
    (transition, active) => createGameLevelSession(source, transition.levelId, {
      spawnId: transition.spawnId, health: active.frame.health, consumed: active.consumedEntityIds,
    }, executable))
  expect(result.trace.flatMap(tick => tick.events)).toEqual(keyboard.events)
  expect(result.trace.flatMap(tick => tick.behaviorEvents)).toEqual(keyboard.behaviorEvents)
  expect(result.session.frame).toMatchObject(keyboard.final)
  result.session.stop()
})

it('rejects invalid future action values before replay changes the world', () => {
  const session: GameSession = createGameLevelSession(valleySource(), 'bridge')
  const good = { tick: 1, clearGeneration: 0, sample: { x: 1, y: 0, interactions: 0 } }
  const bad = { ...good, tick: 2, sample: { ...good.sample, y: 1 } }
  expect(() => replayGameTicks(session, 2, { version: 1, ticks: [good, bad] })).toThrow('Invalid Game action tick')
  expect(session.frame.tick).toBe(0)
  const wrongLocalTick = { ...good, tick: 2 }
  expect(() => session.step(wrongLocalTick)).toThrow('Expected Game action tick 1')
  expect(session.frame.tick).toBe(0)
  session.stop()
})
