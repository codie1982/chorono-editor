import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, selectGameLevel, stepGameHistory } from '../../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import type { GameProjectSourceV1, Level } from '../types'
import { assertGameProject } from '../validation'
import {
  applyGameSettings, createConfiguredGame, DEFAULT_GAME_SETTINGS, gameEditorStartupLevel, gameSettingsFor,
} from './gameSettings'

const level: Level = {
  id: 'courtyard', name: 'Courtyard', width: 640, height: 360, entities: [],
  spawns: [{ id: 'arrival', name: 'Arrival', x: 150, y: 100 }], exits: [],
}
const second: Level = { ...level, id: 'bridge', name: 'Bridge' }
const portrait = { width: 1080, height: 1920, scaling: 'fill' } as const

it('creates the game and its template level in one project command and portable round trip', () => {
  const before = initHistory(emptyScene())
  const after = selectGameLevel(dispatchGameCommand(before, makeGameCommand('Create Game', source => createConfiguredGame(
    source, { name: '  Valley Gate  ', template: 'blank-2d', display: portrait, buildProfile: 'web' }, level, 'valley',
  ))), level.id)
  expect(after.gameWorkspace?.present?.levels).toEqual([level])
  expect(after.gameWorkspace?.past).toEqual([null])
  expect(after.gameWorkspace?.present?.games[0]).toEqual({
    id: 'valley', name: 'Valley Gate', entryLevelId: 'courtyard', levelIds: ['courtyard'],
    inputProfile: 'keyboard-touch', buildProfile: 'web',
    settings: { schemaVersion: 1, template: 'blank-2d', version: '1.0.0', display: portrait, editorStartupLevelId: 'courtyard' },
  })
  const envelope = makeSessionProject(after, 'setup')
  expect(envelope.editorSession.version).toBe(3)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(envelope))).history
  expect(reopened.gameWorkspace).toEqual(after.gameWorkspace)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present).toBeNull()
})

it('reads older projects without persisting defaults and keeps startup independent of the runtime entry', () => {
  const legacy: GameProjectSourceV1 = {
    version: 1, definitions: [], levels: [level, second],
    games: [{ id: 'valley', name: 'Valley Gate', levelIds: [level.id, second.id], entryLevelId: level.id }],
  }
  const game = legacy.games[0]
  expect(() => assertGameProject(legacy)).not.toThrow()
  expect(gameSettingsFor(game)).toBe(DEFAULT_GAME_SETTINGS)
  expect(game.settings).toBeUndefined()
  const draft = {
    name: game.name, entryLevelId: level.id, buildProfile: 'mac-arm64' as const,
    settings: { ...DEFAULT_GAME_SETTINGS, editorStartupLevelId: second.id },
  }
  const updated = applyGameSettings(legacy, game.id, draft)
  expect(updated.levels).toBe(legacy.levels)
  expect(updated.games[0].entryLevelId).toBe(level.id)
  expect(gameEditorStartupLevel(updated.games[0], updated.levels)).toBe(second.id)
  expect(gameEditorStartupLevel(updated.games[0], [level])).toBe(level.id)
  expect(applyGameSettings(updated, game.id, draft)).toBe(updated)
})

it('rejects invalid display, unsupported versions and links outside the edited game', () => {
  const request = { name: 'Valley Gate', template: 'blank-2d' as const, display: { ...portrait, width: 0 } }
  expect(() => createConfiguredGame(undefined, request, level, 'valley')).toThrow('width and height')
  const source = createConfiguredGame(undefined, { ...request, display: portrait }, level, 'valley')
  const game = source.games[0]
  const draft = { name: game.name, entryLevelId: game.entryLevelId, settings: gameSettingsFor(game) }
  expect(() => applyGameSettings(source, game.id, { ...draft, settings: { ...draft.settings, version: 'beta' } })).toThrow('version')
  expect(() => applyGameSettings({ ...source, levels: [level, second] }, game.id, {
    ...draft, settings: { ...draft.settings, editorStartupLevelId: second.id },
  })).toThrow('startup level')
  expect(() => assertGameProject({ ...source, games: [{ ...game, settings: { ...draft.settings, schemaVersion: 2 } }] }))
    .toThrow('Unsupported Game Settings version')
})

it('round trips authored general metadata and rejects invalid source before commit', () => {
  const request = { name: 'Game', template: 'blank-2d' as const, display: portrait }
  const command = makeGameCommand('Create Game', source => createConfiguredGame(source, request, level, 'game'))
  const before = dispatchGameCommand(initHistory(emptyScene()), command)
  const draft = { name: 'Game', entryLevelId: level.id, settings: { ...DEFAULT_GAME_SETTINGS,
    metadata: { company: 'Chorono', buildNumber: 12, locale: 'tr-TR', homepage: 'https://example.com' } } }
  const after = dispatchGameCommand(before, makeGameCommand('Game metadata', source => applyGameSettings(source!, 'game', draft)))
  const state = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(after, 'project')))).history
  expect(state.gameWorkspace?.present?.games[0].settings?.metadata).toEqual(draft.settings.metadata)
  expect(stepGameHistory(state, 'undo').gameWorkspace?.present).toEqual(before.gameWorkspace?.present)
  expect(() => applyGameSettings(after.gameWorkspace!.present!, 'game', { ...draft,
    settings: { ...draft.settings, metadata: { ...draft.settings.metadata, buildNumber: 0 } } })).toThrow('build number')
})
