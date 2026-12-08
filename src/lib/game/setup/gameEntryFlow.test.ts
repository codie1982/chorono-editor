import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import type { Level } from '../types'
import { assertGameProject } from '../validation'
import { createGameEntryFlow, retargetGameEntryFlow, setGameEntryFlowSpawn } from './gameEntryFlow'
import { resolveGameLaunch } from './gameLaunch'
import { applyGameSettings, createConfiguredGame, DEFAULT_GAME_SETTINGS, gameSettingsFor } from './gameSettings'

const first: Level = { id: 'first', name: 'Start', width: 640, height: 360, entities: [], spawns: [], exits: [] }
const second: Level = { ...first, id: 'second', name: 'Second', spawns: [
  { id: 'automatic', name: 'Automatic', x: 6, y: 7 }, { id: 'explicit', name: 'Explicit', x: 30, y: 40 },
] }
const options = { name: 'Game', template: 'blank-2d', display: DEFAULT_GAME_SETTINGS.display } as const
const target = { gameId: 'game' } as const

it('creates linked nodes and preserves their IDs across a portable round trip, Undo and Redo', () => {
  const source = createConfiguredGame(undefined, options, first, target.gameId)
  const game = { ...source.games[0], levelIds: [first.id, second.id] }
  const before = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => ({
    ...source, levels: [first, second], games: [game],
  })))
  const flow = game.entryFlow!
  expect(flow.start.nextNodeId).toBe(flow.loadLevel.id)
  const entryFlow = setGameEntryFlowSpawn(retargetGameEntryFlow(flow, second.id), 'explicit')
  const command = makeGameCommand('Change runtime entry', current => applyGameSettings(current!, target.gameId, {
    name: game.name, settings: gameSettingsFor(game), entryLevelId: second.id, entryFlow,
  }))
  const saved = dispatchGameCommand(before, command)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(saved, 'project')))).history
  expect(resolveGameLaunch(reopened.gameWorkspace!.present!, target)).toMatchObject({
    level: { id: second.id },
    spawnId: 'explicit',
    flow: { id: flow.id, start: { id: flow.start.id }, loadLevel: { id: flow.loadLevel.id, levelId: second.id, spawnId: 'explicit' } },
  })
  const undone = stepGameHistory(reopened, 'undo')
  expect(resolveGameLaunch(undone.gameWorkspace!.present!, target).level.id).toBe(first.id)
  const redone = stepGameHistory(undone, 'redo')
  expect(resolveGameLaunch(redone.gameWorkspace!.present!, target).flow).toEqual(entryFlow)
})

it('keeps a removed spawn repairable and clears explicit selection when retargeting a level', () => {
  const source = createConfiguredGame(undefined, options, first, target.gameId)
  const game = { ...source.games[0], levelIds: [first.id, second.id] }
  const stale = setGameEntryFlowSpawn(game.entryFlow!, 'explicit')
  const project = { ...source, levels: [first, second], games: [{ ...game, entryFlow: stale }] }
  expect(() => assertGameProject(project)).not.toThrow()
  expect(() => resolveGameLaunch(project, target)).toThrow('Load Level (load-level): Missing spawn explicit in Start.')
  expect(() => applyGameSettings(project, game.id, { name: game.name, settings: gameSettingsFor(game),
    entryLevelId: first.id, entryFlow: stale })).toThrow('Missing spawn explicit in Start.')
  const retargeted = resolveGameLaunch(project, second.id)
  expect(retargeted.level).toBe(second)
  expect(retargeted).not.toHaveProperty('spawnId')
  const repaired = applyGameSettings(project, game.id, { name: game.name, settings: gameSettingsFor(game),
    entryLevelId: first.id, entryFlow: setGameEntryFlowSpawn(stale) })
  expect(resolveGameLaunch(repaired, target).spawnId).toBeUndefined()
  const malformed = { ...project, games: [{ ...game, entryFlow: setGameEntryFlowSpawn(stale, 'invalid/path') }] }
  expect(() => assertGameProject(malformed)).toThrow('Invalid EntryFlow nodes')
})

it('reopens legacy data and keeps a broken typed destination repairable with a node diagnostic', () => {
  const source = createConfiguredGame(undefined, options, first, target.gameId)
  const game = source.games[0]
  const legacy = { ...source, games: [{ ...game, entryFlow: undefined }] }
  expect(resolveGameLaunch(legacy, target)).toMatchObject({ level: { id: first.id }, flow: undefined })
  const broken = { ...source, games: [{ ...game, entryFlow: createGameEntryFlow(game.id, 'removed') }] }
  expect(() => assertGameProject(broken)).not.toThrow()
  expect(() => resolveGameLaunch(broken, target)).toThrow('EntryFlow game · Load Level (load-level): Missing Game level removed.')
  const flow = broken.games[0].entryFlow
  const disconnected = { ...source, games: [{ ...game, entryFlow: { ...flow, start: { ...flow.start, nextNodeId: 'missing-node' } } }] }
  expect(() => assertGameProject(disconnected)).not.toThrow()
  expect(() => resolveGameLaunch(disconnected, target)).toThrow('Start (start): connect to Load Level')
  const updated = applyGameSettings(disconnected, game.id, {
    name: game.name, settings: gameSettingsFor(game), entryLevelId: first.id, entryFlow: retargetGameEntryFlow(disconnected.games[0].entryFlow, first.id),
  })
  expect(resolveGameLaunch(updated, target).level).toBe(first)
  const unknown = { ...source, games: [{ ...game, entryFlow: { ...flow, version: 2 } }] }
  expect(() => assertGameProject(unknown)).toThrow('Unsupported EntryFlow version in Game game.')
})
