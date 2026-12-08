import { expect, it } from 'vitest'
import { describeLevelIssues } from '../project'
import { createGameCamera2DFollow } from '../render/gameCamera2D'
import { DEFAULT_GAME_SETTINGS } from '../setup/gameSettings'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { assertGameProject } from '../validation'
import { createGameLevelEntrySession, createGameLevelSession, GameRun, type GameRunPorts } from '.'

const landscape = { width: 1920, height: 1080 }
const portrait = { width: 1080, height: 1920 }
const playerId = 'walker'

/** Put a 32-unit Player against a fixed box whose near edge is x=2316. */
function cameraScene(): GameProjectSourceV1 {
  const walker: SceneEntity = {
    id: playerId, name: 'Walker', definitionId: 'actor',
    transform: { x: 640, y: 270, rotation: 0, scaleX: 1, scaleY: 1 }, components: [],
  }
  const wall: SceneEntity = {
    id: 'wall', name: 'Wall', transform: { ...walker.transform, x: 2336 },
    components: [{ id: 'solid', type: 'boxCollider2d', width: 40, height: 140 }],
  }
  const level: Level = {
    id: 'level', name: 'Long level', width: 2400, height: 540, entities: [walker, wall],
    camera2d: { id: 'camera', name: 'Game camera', x: 640, y: 270, viewHeight: 360,
      follow: { ...createGameCamera2DFollow(playerId), deadZone: { x: 80, y: 0 } } },
    spawns: [{ id: 'near', name: 'Near', x: 900, y: 270 }, { id: 'wall', name: 'At wall', x: 2300, y: 270 }],
    exits: [],
  }
  return {
    version: 1, levels: [level], games: [{ id: 'walk', name: 'Walk', levelIds: [level.id], entryLevelId: level.id }],
    definitions: [{ id: 'actor', name: 'Actor', revision: 1, components: [
      { id: 'motion', type: 'player2d', speed: 600 },
      { id: 'body', type: 'boxCollider2d', width: 32, height: 32 },
    ] }],
  }
}

it.each([30, 60, 120])('follows committed physics and fits the level at %d Hz', rate => {
  const source = cameraScene()
  const saved = structuredClone(source)
  const session = createGameLevelSession(source, 'level', {}, undefined, undefined, landscape)
  expect(session.frame.camera2d).toMatchObject({ x: 640, y: 270, viewHeight: 360 })
  expect(session.frame.previousCamera2d).toBe(session.frame.camera2d)
  session.play()
  session.input.press('KeyD')
  for (let i = 0; i < 26 * rate / 60; i++) session.advance(1000 / rate)
  // Tick 26 lies between integer microseconds. End on the following microsecond.
  session.advance(0.001)
  expect(session.frame).toMatchObject({ tick: 26, actors: [{ x: 900 }, { x: 2336 }], camera2d: { x: 820 } })
  for (let i = 0; i < 3 * rate; i++) session.advance(1000 / rate)
  expect(session.frame.actors[0].x).toBe(2300)
  expect(session.frame.camera2d?.x).toBe(2080)
  session.pause()
  expect(session.frame.previousCamera2d).toBe(session.frame.camera2d)
  expect(session.step().camera2d?.x).toBe(2080)
  session.stop()
  expect(source).toEqual(saved)
})

it('pins the authored design and snaps previous and current camera at entry and respawn', () => {
  const source = cameraScene()
  const { session: startup } = createGameLevelEntrySession(source, 'level', undefined, undefined, landscape)
  expect(startup.frame).toMatchObject({ tick: 0, camera2d: { x: 820, y: 270 }, cameraDesign: landscape })
  expect(startup.frame.previousCamera2d).toBe(startup.frame.camera2d)
  startup.stop()

  const atWall = (design: typeof portrait) => createGameLevelSession(source, 'level', { spawnId: 'wall' }, undefined, undefined, design)
  const wide = atWall(landscape), tall = atWall(portrait)
  expect(wide.frame.actors).toEqual(tall.frame.actors)
  expect(wide.frame.camera2d?.x).toBe(2080)
  expect(tall.frame.camera2d?.x).toBe(2220)
  expect(tall.frame.previousCamera2d).toBe(tall.frame.camera2d)
  wide.stop()
  tall.stop()
})

it('uses the launching Game design for the same Level on standalone checkpoint restore', () => {
  const source = cameraScene()
  const existing = source.games[0]
  const other = { ...existing, id: 'portrait', settings: {
    ...DEFAULT_GAME_SETTINGS, display: { ...portrait, scaling: 'fit' as const },
  } }
  const project = { ...source, games: [...source.games, other] }
  const ports: GameRunPorts = {
    renderer: { load() {}, draw() {}, clear() {} },
    createAudio: () => ({ unlock: async () => {}, play: async () => {}, dispose() {} }),
    report() {},
  }
  const run = new GameRun(project, other.id, ports)
  run.load({ version: 1, gameId: other.id, levelId: 'level', spawnId: 'wall', tick: 20, progress: {}, consumed: [] })
  expect(run.frame).toMatchObject({ cameraDesign: portrait, camera2d: { x: 2220 } })
  run.dispose()
})

it('keeps a stale link repairable and rejects it with a Camera2D source diagnostic before Play', () => {
  const source = cameraScene()
  const level = source.levels[0]
  const follow = level.camera2d!.follow!
  const broken = { ...source, levels: [{ ...level, camera2d: { ...level.camera2d!, follow: { ...follow, targetId: 'missing' } } }] }
  expect(() => assertGameProject(broken)).not.toThrow()
  const expected = 'Camera2D Game camera (camera) · Follow Target (missing): choose a Player Actor in this level.'
  expect(describeLevelIssues(broken, broken.levels[0])).toContain(expected)
  expect(() => createGameLevelSession(broken, 'level')).toThrow(expected)

  const outside = { ...source, levels: [{ ...level, camera2d: { ...level.camera2d!, follow: {
    ...follow, bounds: { kind: 'custom' as const, x: 2300, y: 0, width: 200, height: 100 },
  } } }] }
  expect(() => assertGameProject(outside)).not.toThrow()
  expect(() => createGameLevelSession(outside, 'level')).toThrow('Camera Zone must be contained in the level bounds.')
})
