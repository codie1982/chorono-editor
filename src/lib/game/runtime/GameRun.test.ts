import { expect, it, vi } from 'vitest'
import type { GameBehaviorGraph } from '../behavior/types'
import { DEFAULT_GAME_INPUT_MAP } from '../input/gameInputMap'
import type { GameInputTraceRow } from '../input/gameInputTrace'
import { createGameEntryFlow } from '../setup/gameEntryFlow'
import { DEFAULT_GAME_SETTINGS } from '../setup/gameSettings'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { GameLifecycleError, GameRun, type GameActionTick, type GameRunPorts } from '.'

/** The player moves 1 design unit per tick and spawns at the trigger's near edge. */
function project(): GameProjectSourceV1 {
  const player: SceneEntity = {
    id: 'player', name: 'Player', transform: { x: 5, y: 20, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'body', type: 'boxCollider2d', width: 2, height: 2 }, { id: 'move', type: 'player2d', speed: 60 }],
  }
  const exit: SceneEntity = {
    id: 'gate', name: 'Gate', transform: { ...player.transform, x: 36 },
    components: [{ id: 'sensor', type: 'trigger2d', width: 10, height: 10, priority: 0 }],
  }
  const home: Level = {
    id: 'home', name: 'Home', width: 100, height: 100, entities: [player, exit],
    spawns: [{ id: 'start', name: 'Start', x: 30, y: 20 }],
    exits: [{ id: 'go', entityId: 'gate', levelId: 'garden', spawnId: 'arrival' }],
    behaviors: [{ entityId: 'gate', graphId: 'route', exitId: 'go' }],
  }
  const garden: Level = {
    id: 'garden', name: 'Garden', width: 200, height: 100,
    entities: [player], spawns: [{ id: 'arrival', name: 'Arrival', x: 80, y: 20 }], exits: [],
  }
  return {
    version: 1, definitions: [], levels: [home, garden],
    games: [{ id: 'game', name: 'Test', levelIds: ['home', 'garden'], entryLevelId: 'home',
      entryFlow: createGameEntryFlow('game', 'home') }],
    behaviorGraphs: [{ id: 'route', name: 'Route', version: 1, entries: { enter: 'sound' },
      nodes: [{ id: 'sound', type: 'playSound', assetId: 'click', next: 'request' }, { id: 'request', type: 'requestLevel' }] }],
  }
}

/** Record port calls without creating a renderer, sound device or event source. */
function nullHost() {
  const observed: string[] = []
  let recording = 0
  const ports: GameRunPorts = {
    renderer: {
      load: vi.fn(frame => { observed.push(`load:${frame.width}:${frame.tick}`) }),
      draw: vi.fn(frame => { observed.push(`draw:${frame.width}:${frame.tick}`) }),
      clear: vi.fn(() => { observed.push('clear') }),
    },
    createAudio() {
      const current = ++recording
      observed.push(`createAudio:${current}`)
      return {
        unlock: async () => { observed.push(`unlock:${current}`) },
        play: async id => { observed.push(`play:${current}:${id}`) },
        dispose: () => { observed.push(`disposeAudio:${current}`) },
      }
    },
    report: message => { observed.push(message) },
  }
  return { ports, observed }
}

it('loads, steps, stops and disposes without a window, input events or platform resources', () => {
  expect(typeof window).toBe('undefined')
  expect(typeof document).toBe('undefined')
  const source = project()
  const snapshot = structuredClone(source)
  const { ports, observed } = nullHost()
  const run = new GameRun(source, 'game', ports)

  expect(run.state).toBe('ready')
  expect(() => run.step()).toThrow(expect.objectContaining({
    name: 'GameLifecycleError', code: 'invalid-game-lifecycle', operation: 'step', state: 'ready', expected: 'paused',
  }))
  run.load()
  expect(run.state).toBe('paused')
  run.advance(80)
  expect(run.frame?.tick).toBe(0)
  run.step()
  expect(run.frame?.tick).toBe(1)
  expect(run.frame?.actors[0].x).toBe(30)
  expect(run.checkpoint()).toMatchObject({ tick: 1, levelId: 'home', spawnId: 'start' })
  run.stop()
  run.stop()
  expect(run.state).toBe('ready')
  expect(run.input).toBeUndefined()
  expect(run.checkpoint()).toBeUndefined()
  run.dispose()
  run.dispose()
  expect(run.state).toBe('disposed')
  expect(() => run.load()).toThrow(GameLifecycleError)
  expect(observed).toEqual(['createAudio:1', 'load:100:0', 'Home', 'draw:100:1', 'disposeAudio:1', 'clear'])
  expect(source).toEqual(snapshot)
})

it('reports and plays one tick, stages the next world and releases the old world before drawing', () => {
  const { ports, observed } = nullHost()
  const run = new GameRun(project(), 'game', ports)
  run.load()
  run.resume()
  expect(() => run.resume()).toThrow(GameLifecycleError)
  run.input!.press('KeyD')
  run.advance(17)
  expect(run.state).toBe('playing')
  expect(run.frame?.actors[0].x).toBe(80)
  expect(run.checkpoint()).toMatchObject({ tick: 1, levelId: 'garden', spawnId: 'arrival' })
  run.advance(17)
  expect(run.frame?.actors[0].x).toBe(80)
  run.input!.press('KeyD')
  run.pause()
  run.step()
  expect(run.frame?.actors[0].x).toBe(80)
  run.dispose()
  expect(observed).toEqual([
    'createAudio:1', 'load:100:0', 'Home', 'unlock:1', 'play:1:click',
    'createAudio:2', 'load:200:0', 'disposeAudio:1', 'Garden', 'draw:200:0',
    'draw:200:1', 'draw:200:1', 'draw:200:2', 'disposeAudio:2', 'clear',
  ])
})

it.each([false, true])('defers a same-tick level until Resume (candidate failure: %s)', reject => {
  const route: GameBehaviorGraph = { id: 'route', name: 'Pause and travel', version: 2,
    entries: { enter: 'pause' }, nodes: [{ id: 'pause', type: 'pauseGame', next: 'request' }, { id: 'request', type: 'requestLevel' }],
    dataNodes: [], dataLinks: [] }
  const { ports, observed } = nullHost()
  const load = ports.renderer.load
  const run = new GameRun({ ...project(), behaviorGraphs: [route] }, 'game', { ...ports, renderer: {
    ...ports.renderer,
    load(frame) {
      if (reject && frame.width === 200) throw new Error('rejected garden')
      load(frame)
    },
  } })
  run.load()
  run.resume()
  run.input!.press('KeyD')
  expect(run.advance(100)).toEqual({ action: 'pause', tick: 1, entityId: 'gate', graphId: 'route', nodeId: 'pause' })
  expect(run.state).toBe('paused')
  expect(run.frame).toMatchObject({ tick: 1, width: 100, levelRequest: { levelId: 'garden' } })
  expect(run.frame?.droppedMs).toBeCloseTo(100 - 1000 / 60)
  expect(observed).not.toContain('createAudio:2')
  expect(run.requestFlowAction('pause')).toBe(false)
  expect(run.advance(100)).toBeUndefined()
  expect(run.frame?.tick).toBe(1)
  expect(run.requestFlowAction('resume')).toBe(true)
  expect(run.state).toBe('playing')
  expect(run.frame?.levelRequest).toBeUndefined()
  expect(run.frame).toMatchObject(reject ? { tick: 1, width: 100, actors: [{ x: 31 }, { id: 'gate' }] }
    : { tick: 0, width: 200, actors: [{ x: 80 }] })
  expect(run.advance(17)).toBeUndefined()
  expect(run.frame?.actors[0].x).toBe(reject ? 31 : 80)
  expect(run.frame?.tick).toBe(reject ? 2 : 1)
  expect(observed.includes('disposeAudio:1')).toBe(!reject)
  run.dispose()
})

it('uses the launching Game input map at a shared entry, next level and checkpoint', () => {
  const source = project()
  const customInput = { ...DEFAULT_GAME_INPUT_MAP,
    keyboard: { ...DEFAULT_GAME_INPUT_MAP.keyboard, 'move-right': ['KeyL'] } }
  const second = { ...source.games[0], id: 'second', entryFlow: createGameEntryFlow('second', 'home'),
    settings: { ...DEFAULT_GAME_SETTINGS, input: customInput } }
  const shared = { ...source, games: [...source.games, second] }
  const legacy = new GameRun(shared, 'game', nullHost().ports)
  legacy.load()
  expect(legacy.input!.acceptsKey('KeyD')).toBe(true)
  expect(legacy.input!.acceptsKey('KeyL')).toBe(false)
  legacy.dispose()

  const run = new GameRun(shared, second.id, nullHost().ports)
  run.load()
  run.resume()
  run.input!.press('KeyD')
  run.advance(17)
  expect(run.frame?.actors[0].x).toBe(30)
  run.input!.press('KeyL')
  run.advance(17)
  expect(run.checkpoint()).toMatchObject({ gameId: 'second', levelId: 'garden', tick: 2 })
  run.advance(17)
  expect(run.frame?.actors[0].x).toBe(80)
  run.input!.press('KeyL')
  run.advance(17)
  expect(run.frame?.actors[0].x).toBe(81)
  const checkpoint = run.checkpoint()!
  run.stop()
  run.load(checkpoint)
  expect(run.input!.acceptsKey('KeyD')).toBe(false)
  expect(run.input!.acceptsKey('KeyL')).toBe(true)
  run.dispose()
})

it('records committed local and global input ticks from the standalone run across a handoff', () => {
  const records: { input: GameActionTick; globalTick: number; level: string }[] = []
  const rows: GameInputTraceRow[] = []
  const run = new GameRun(project(), 'game', { ...nullHost().ports,
    recordInput: (input, globalTick, level) => { records.push({ input, globalTick, level }) },
  })
  run.load()
  run.resume()
  run.input!.setObserver(row => rows.push(row))
  run.input!.press('KeyE')
  run.input!.release('KeyE')
  run.advance(1)
  expect(rows).toEqual([])
  run.input!.press('KeyD')
  run.advance(250)
  expect(rows.filter(row => row.action === 'interact').map(({ tick, phase }) => [tick, phase])).toEqual([[1, 'press'], [1, 'release']])
  run.input!.press('KeyE')
  run.input!.release('KeyE')
  run.advance(34)
  expect(records.map(({ input, globalTick, level }) => [globalTick, level, input.tick, input.sample.x, input.sample.interactions]))
    .toEqual([[1, 'home', 1, 1, 1], [2, 'garden', 1, 0, 1], [3, 'garden', 2, 0, 0]])
  run.stop()
  run.advance(17)
  expect(records).toHaveLength(3)
})

it('leaves a paused world ready to continue after a rejected candidate renderer load', () => {
  const { ports, observed } = nullHost()
  const load = ports.renderer.load
  let reject = true
  const run = new GameRun(project(), 'game', { ...ports, renderer: {
    ...ports.renderer,
    load(frame) {
      if (frame.width === 200 && reject) throw new Error('fixture renderer rejected the candidate')
      load(frame)
    },
  } })
  run.load()
  run.input!.press('KeyD')
  run.step()
  expect(run.state).toBe('paused')
  expect(run.checkpoint()).toMatchObject({ tick: 1, levelId: 'home', spawnId: 'start' })
  expect(observed).toContain('disposeAudio:2')
  expect(observed).not.toContain('disposeAudio:1')
  expect(observed).toContain('Could not enter the next level. Error: fixture renderer rejected the candidate')
  reject = false
  run.input!.release('KeyD')
  run.input!.press('KeyA')
  run.step()
  run.input!.release('KeyA')
  run.input!.press('KeyD')
  run.step()
  expect(run.state).toBe('paused')
  expect(run.checkpoint()).toMatchObject({ tick: 3, levelId: 'garden', spawnId: 'arrival' })
  run.dispose()
})

it.each(['load', 'cancel', 'fail'] as const)('holds the source tick during Loading and can %s a pending level', decision => {
  const { ports, observed } = nullHost()
  const run = new GameRun(project(), 'game', { ...ports, deferLevelTransition: true, renderer: {
    ...ports.renderer,
    load(frame) {
      if (decision === 'fail' && frame.width === 200) throw new Error('Cannot prepare Garden')
      ports.renderer.load(frame)
    },
  } })
  run.load()
  run.resume()
  run.input!.press('KeyD')
  run.advance(100)
  expect(run.pendingLevel).toMatchObject({ levelId: 'garden', spawnId: 'arrival', tick: 1 })
  expect(run.frame?.tick).toBe(1)
  expect(run.canCheckpoint).toBe(false)
  expect(observed).not.toContain('createAudio:2')
  run.advance(1000)
  expect(run.frame?.tick).toBe(1)
  if (decision === 'cancel') run.cancelLevelTransition()
  else expect(run.completeLevelTransition()).toBe(decision === 'load')
  expect(run.pendingLevel).toBeUndefined()
  expect(run.completeLevelTransition()).toBe(false)
  expect(run.frame?.actors[0].x).toBe(decision === 'load' ? 80 : 31)
  expect(observed.includes('disposeAudio:1')).toBe(decision === 'load')
  run.advance(17)
  expect(run.frame?.actors[0].x).toBe(decision === 'load' ? 80 : 31)
  run.dispose()
})

it.each(['won', 'lost'] as const)('finishes %s on a committed tick and retries at the authored spawn', outcome => {
  const source = project()
  const route: GameBehaviorGraph = { id: 'route', name: 'Finish', version: 2, entries: { enter: 'finish' },
    nodes: [{ id: 'finish', type: 'finishGame', outcome, next: 'exit' }, { id: 'exit', type: 'requestLevel' }], dataNodes: [], dataLinks: [] }
  const game = source.games[0], flow = game.entryFlow!
  const home = source.levels[0]
  const start = { id: 'chosen', name: 'Chosen spawn', x: 30, y: 20 }
  const { ports } = nullHost()
  let rejectRetry = false
  const run = new GameRun({ ...source, games: [{ ...game, entryFlow: { ...flow, loadLevel: { ...flow.loadLevel, spawnId: start.id } } }],
    levels: [{ ...home, spawns: [{ ...home.spawns[0], x: 10 }, start] }, source.levels[1]], behaviorGraphs: [route],
  }, game.id, { ...ports, renderer: { ...ports.renderer, load(frame) {
    if (rejectRetry) throw new Error('Retry failed')
    ports.renderer.load(frame)
  } } })
  run.load()
  expect(run.checkpoint()).toMatchObject({ spawnId: 'chosen', tick: 0 })
  run.resume()
  run.input!.press('KeyD')
  expect(run.advance(100)).toMatchObject({ action: 'finish', outcome, tick: 1 })
  expect(run.outcome).toBe(outcome)
  expect(run.state).toBe('paused')
  expect(run.frame?.levelRequest).toBeUndefined()
  expect(run.pendingLevel).toBeUndefined()
  expect(run.checkpoint()).toBeUndefined()
  run.step()
  expect(run.frame?.tick).toBe(1)
  rejectRetry = true
  expect(() => run.retry()).toThrow('Retry failed')
  expect(run.outcome).toBe(outcome)
  expect(run.frame?.tick).toBe(1)
  rejectRetry = false
  run.retry()
  expect(run.outcome).toBeUndefined()
  expect(run.frame?.actors[0].x).toBe(30)
  expect(run.checkpoint()).toMatchObject({ spawnId: 'chosen', tick: 0 })
  run.dispose()
})
