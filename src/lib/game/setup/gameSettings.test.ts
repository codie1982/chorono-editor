import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, selectGameLevel, stepGameHistory } from '../../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import { DEFAULT_GAME_HUD } from '../hud/gameHud'
import { DEFAULT_GAME_INPUT_MAP } from '../input/gameInputMap'
import { DEFAULT_GAME_SIDE_SCROLLER_PHYSICS } from '../physics2d'
import type { GameProjectSourceV1, Level } from '../types'
import { createGameUiScreen } from '../ui-screen'
import { assertGameProject } from '../validation'
import { createGameEntryFlow } from './gameEntryFlow'
import {
  applyGameSettings, createConfiguredGame, DEFAULT_GAME_SETTINGS, gameDefaultLevelProfile, gameEditorStartupLevel, gameSettingsFor,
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
    entryFlow: createGameEntryFlow('valley', 'courtyard'),
    inputProfile: 'keyboard-touch', buildProfile: 'web',
    settings: { schemaVersion: 1, template: 'blank-2d', version: '1.0.0', display: portrait },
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
    settings: DEFAULT_GAME_SETTINGS,
  }
  const updated = applyGameSettings(legacy, game.id, draft)
  expect(updated.levels).toBe(legacy.levels)
  expect(updated.games[0].entryLevelId).toBe(level.id)
  expect(gameEditorStartupLevel(updated.games[0], updated.levels, second.id)).toBe(second.id)
  expect(gameEditorStartupLevel(updated.games[0], [level], second.id)).toBe(level.id)
  expect(applyGameSettings(updated, game.id, draft)).toBe(updated)
})

it('rejects invalid display, unsupported versions and links outside the edited game', () => {
  const request = { name: 'Valley Gate', template: 'blank-2d' as const, display: { ...portrait, width: 0 } }
  expect(() => createConfiguredGame(undefined, request, level, 'valley')).toThrow('width and height')
  const source = createConfiguredGame(undefined, { ...request, display: portrait }, level, 'valley')
  const game = source.games[0]
  const draft = { name: game.name, entryLevelId: game.entryLevelId, settings: gameSettingsFor(game) }
  expect(() => applyGameSettings(source, game.id, { ...draft, settings: { ...draft.settings, version: 'beta' } })).toThrow('version')
  expect(() => applyGameSettings({ ...source, levels: [level, second] }, game.id, { ...draft, entryLevelId: second.id }))
    .toThrow('runtime entry level')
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

it('stores the new-level profile independently of profiles on existing levels', () => {
  const request = { name: 'Game', template: 'blank-2d' as const, display: portrait, defaultLevelProfile: '2.5d' as const }
  const source = createConfiguredGame(undefined, request, level, 'game')
  expect(gameDefaultLevelProfile(source.games[0])).toBe('2.5d')
  expect(source.levels[0].profile).toBe('2.5d')
  const draft = { name: request.name, entryLevelId: level.id, settings: { ...source.games[0].settings!, defaultLevelProfile: '2d' as const } }
  const updated = applyGameSettings(source, 'game', draft)
  expect(gameDefaultLevelProfile(updated.games[0])).toBe('2d')
  expect(updated.levels).toBe(source.levels)
  expect(gameDefaultLevelProfile()).toBe('2d')
  expect(() => assertGameProject({ ...updated, games: [{ ...updated.games[0], settings: { ...draft.settings, defaultLevelProfile: '3d' } }] }))
    .toThrow('Choose a supported default Game level profile.')
})

it('keeps current level physics and defaults scoped through portable save and one Undo', () => {
  const request = { name: 'Game', template: 'side-scroller' as const, display: portrait }
  const original = createConfiguredGame(undefined, request, level, 'game')
  expect(original.levels[0].physics2d).toEqual(DEFAULT_GAME_SIDE_SCROLLER_PHYSICS)
  const source = { ...original, levels: [...original.levels, second],
    games: [{ ...original.games[0], levelIds: [level.id, second.id] }] }
  const before = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create game', () => source))
  const physics2d = { ...DEFAULT_GAME_SIDE_SCROLLER_PHYSICS, gravityY: 1770, maxFallSpeed: 1200 }
  const draft = { name: 'Game', entryLevelId: level.id, settings: { ...gameSettingsFor(source.games[0]), defaultPhysics2d: undefined },
    levelPhysics: { levelId: level.id, physics2d } }
  const changed = dispatchGameCommand(before, makeGameCommand('Update Game Settings', current => applyGameSettings(current!, 'game', draft)))
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(changed, 'physics')))).history
  const saved = reopened.gameWorkspace!.present!
  expect(saved.levels[0].physics2d).toEqual(physics2d)
  expect(saved.levels[1]).toEqual(second)
  expect(saved.games[0].settings).not.toHaveProperty('defaultPhysics2d')
  expect(applyGameSettings(saved, 'game', draft)).toBe(saved)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present).toEqual(source)
  expect(() => assertGameProject({ ...saved, levels: [{ ...saved.levels[0], physics2d: { ...physics2d, gravityY: 0 } }, second] }))
    .toThrow('Gravity must be between')
  expect(() => applyGameSettings(source, 'game', { ...draft, levelPhysics: { ...draft.levelPhysics, levelId: 'foreign' } }))
    .toThrow('Choose a level in this game')
})

it('persists custom device bindings for one Game sharing a Level and restores legacy input in one Undo', () => {
  const request = { name: 'Game', template: 'blank-2d' as const, display: portrait }
  const seed = createConfiguredGame(undefined, request, level, 'game')
  const source = { ...seed, games: [...seed.games, { ...seed.games[0], id: 'other', entryFlow: undefined }] }
  const before = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create games', () => source))
  const input = { ...DEFAULT_GAME_INPUT_MAP, keyboard: { ...DEFAULT_GAME_INPUT_MAP.keyboard, interact: ['KeyF'] },
    devices: { ...DEFAULT_GAME_INPUT_MAP.devices, touch: false } }
  expect(createConfiguredGame(undefined, { ...request, input }, level, 'preset').games[0].settings?.input).toEqual(input)
  const draft = { name: request.name, entryLevelId: level.id, settings: { ...gameSettingsFor(seed.games[0]), input } }
  const changed = dispatchGameCommand(before, makeGameCommand('Update Game Settings', current => applyGameSettings(current!, 'game', draft)))
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(changed, 'input')))).history
  const persisted = reopened.gameWorkspace!.present!
  expect(persisted.games.map(game => game.settings?.input)).toEqual([input, undefined])
  expect(applyGameSettings(persisted, 'game', structuredClone(draft))).toBe(persisted)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present).toEqual(source)
  const reverted = applyGameSettings(persisted, 'game', { ...draft, settings: { ...draft.settings, input: undefined } })
  expect(reverted.games[0].settings).not.toHaveProperty('input')
  const invalid = { ...input, keyboard: { ...input.keyboard, pause: ['KeyF'] } }
  expect(() => applyGameSettings(persisted, 'game', { ...draft, settings: { ...draft.settings, input: invalid } }))
    .toThrow('KeyF is already assigned')
})

it('round trips a screen HUD for the selected Game, preserves a link, and removes the whole widget in one undoable command', () => {
  const request = { name: 'Game', template: 'blank-2d' as const, display: portrait }
  const seed = createConfiguredGame(undefined, request, level, 'game')
  const source = { ...seed, games: [...seed.games, { ...seed.games[0], id: 'other', entryFlow: undefined }] }
  const before = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create games', () => source))
  const hud = { ...DEFAULT_GAME_HUD, compositionId: 'health-art', safeArea: { ...DEFAULT_GAME_HUD.safeArea, right: 0.1 },
    health: { ...DEFAULT_GAME_HUD.health, label: 'Stamina', anchorX: 'right' as const, marginX: 42 } }
  const draft = { name: request.name, entryLevelId: level.id, settings: { ...gameSettingsFor(seed.games[0]), hud } }
  const changed = dispatchGameCommand(before, makeGameCommand('Update Game Settings', current => applyGameSettings(current!, 'game', draft)))
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(changed, 'HUD')))).history
  const persisted = reopened.gameWorkspace!.present!
  expect(persisted.games.map(game => game.settings?.hud)).toEqual([hud, undefined])
  expect(applyGameSettings(persisted, 'game', structuredClone(draft))).toBe(persisted)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present).toEqual(source)
  const removed = dispatchGameCommand(reopened, makeGameCommand('Update Game Settings', current =>
    applyGameSettings(current!, 'game', { ...draft, settings: { ...draft.settings, hud: undefined } })))
  expect(removed.gameWorkspace?.present?.games[0].settings).not.toHaveProperty('hud')
  expect(stepGameHistory(removed, 'undo').gameWorkspace?.present).toEqual(persisted)
  expect(() => assertGameProject({ ...persisted, games: [{ ...persisted.games[0], settings: { ...draft.settings,
    hud: { ...hud, safeArea: { ...hud.safeArea, left: 0.21 } },
  } }] })).toThrow('hud.safeArea')
})

it('binds the selected Game to a HUD screen in one command, with an authored fallback for older HUD settings', () => {
  const seed = createConfiguredGame(undefined, { name: 'Game', template: 'blank-2d', display: portrait }, level, 'game')
  const screen = createGameUiScreen('status', 'Status', 'hud')
  const menu = createGameUiScreen('pause', 'Pause', 'pause')
  const legacy = { ...DEFAULT_GAME_HUD, compositionId: 'health-art' }
  const settings = { ...gameSettingsFor(seed.games[0]), hud: legacy }
  const game = { ...seed.games[0], settings }
  const source = { ...seed, games: [game, { ...game, id: 'other', entryFlow: undefined }], uiScreens: [screen, menu] }
  const before = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Prepare game', () => source))
  const draft = { name: game.name, entryLevelId: level.id, settings: { ...settings, hudScreenId: screen.id } }
  const after = dispatchGameCommand(before, makeGameCommand('Select HUD Screen', current => applyGameSettings(current!, game.id, draft)))
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(after, 'HUD')))).history
  const persisted = reopened.gameWorkspace!.present!
  expect(persisted.games.map(item => item.settings?.hudScreenId)).toEqual([screen.id, undefined])
  expect(persisted.games[0].settings?.hud).toEqual(legacy)
  expect(applyGameSettings(persisted, game.id, structuredClone(draft))).toBe(persisted)
  expect(applyGameSettings(persisted, game.id, { ...draft, settings })).toBe(persisted)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present).toEqual(source)
  expect(() => applyGameSettings(persisted, game.id, { ...draft, settings: { ...settings, hudScreenId: menu.id } }))
    .toThrow('must have the HUD role')
  expect(() => applyGameSettings(persisted, game.id, { ...draft, settings: { ...settings, hudScreenId: 'missing' } }))
    .toThrow('UI Screen missing is missing')
  const orphaned = { ...persisted, uiScreens: [menu] }
  expect(() => assertGameProject(orphaned)).not.toThrow()
  const cleared = applyGameSettings(orphaned, game.id, { ...draft, settings: { ...settings, hudScreenId: undefined } })
  expect(cleared.games[0].settings).not.toHaveProperty('hudScreenId')
  expect(cleared.games[0].settings?.hud).toEqual(legacy)
})

it('saves a direct 2D HUD link per Game, restores it through Undo and leaves older HUDs available', () => {
  const seed = createConfiguredGame(undefined, { name: 'Game', template: 'blank-2d', display: portrait }, level, 'game')
  const screen = createGameUiScreen('saved-hud', 'Earlier HUD', 'hud')
  const settings = { ...gameSettingsFor(seed.games[0]), hudScreenId: screen.id, hud: DEFAULT_GAME_HUD }
  const game = { ...seed.games[0], settings }
  const source = { ...seed, games: [game, { ...seed.games[0], id: 'other', entryFlow: undefined }], uiScreens: [screen] }
  const session = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Prepare games', () => source))
  const hudComposition = { compositionId: 'full-hud', parameterBinding: { source: 'player.health.ratio', parameterId: 'opacity' } } as const
  const draft = { name: game.name, entryLevelId: level.id, settings: { ...settings, hudComposition } }
  const after = dispatchGameCommand(session, makeGameCommand('Link 2D HUD', current => applyGameSettings(current!, game.id, draft)))
  const saved = after.gameWorkspace!.present!
  expect(saved.games[0].settings?.hudComposition).toEqual(hudComposition)
  expect(saved.games[0].settings?.hudComposition).not.toBe(hudComposition)
  expect(saved.games[0].settings?.hudComposition?.parameterBinding).not.toBe(hudComposition.parameterBinding)
  expect(saved.games[1]).toBe(source.games[1])
  expect(saved.uiScreens).toBe(source.uiScreens)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(after, 'direct-hud')))).history
  const persisted = reopened.gameWorkspace!.present!
  expect(persisted).toEqual(saved)
  expect(applyGameSettings(persisted, game.id, structuredClone(draft))).toBe(persisted)
  expect(applyGameSettings(persisted, game.id, { ...draft, settings })).toBe(persisted)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present).toEqual(source)
  const removed = dispatchGameCommand(reopened, makeGameCommand('Unlink 2D HUD', current =>
    applyGameSettings(current!, game.id, { ...draft, settings: { ...settings, hudComposition: undefined } })))
  expect(removed.gameWorkspace?.present?.games[0].settings).toEqual(settings)
  expect(stepGameHistory(removed, 'undo').gameWorkspace?.present).toEqual(persisted)
  for (const [link, expected] of [
    [null, 'hudComposition.compositionId'],
    [{ compositionId: 'not/a/source' }, 'hudComposition.compositionId'],
    [{ ...hudComposition, parameterBinding: { ...hudComposition.parameterBinding, parameterId: '' } }, 'hudComposition.parameterBinding'],
    [{ ...hudComposition, parameterBinding: { ...hudComposition.parameterBinding, source: 'player.health' } }, 'hudComposition.parameterBinding'],
  ] as const) {
    expect(() => assertGameProject({ ...saved, games: [{ ...game, settings: { ...settings, hudComposition: link } }] })).toThrow(expected)
  }
})

it('assigns a Pause screen only to the selected Game and preserves the independent HUD through save and Undo', () => {
  const seed = createConfiguredGame(undefined, { name: 'Game', template: 'blank-2d', display: portrait }, level, 'game')
  const hud = createGameUiScreen('status', 'Status', 'hud')
  const pause = createGameUiScreen('pause', 'Pause', 'pause')
  const settings = { ...gameSettingsFor(seed.games[0]), hudScreenId: hud.id }
  const game = { ...seed.games[0], settings }
  const source = { ...seed, games: [game, { ...game, id: 'other', entryFlow: undefined }], uiScreens: [hud, pause] }
  const before = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Prepare game', () => source))
  const draft = { name: game.name, entryLevelId: level.id, settings: { ...settings, pauseScreenId: pause.id } }
  const after = dispatchGameCommand(before, makeGameCommand('Select Pause Screen', current => applyGameSettings(current!, game.id, draft)))
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(after, 'Pause')))).history
  const persisted = reopened.gameWorkspace!.present!
  expect(persisted.games.map(item => item.settings?.pauseScreenId)).toEqual([pause.id, undefined])
  expect(persisted.games[0].settings?.hudScreenId).toBe(hud.id)
  expect(applyGameSettings(persisted, game.id, { ...draft, settings })).toBe(persisted)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present).toEqual(source)
  expect(() => applyGameSettings(persisted, game.id, { ...draft, settings: { ...settings, pauseScreenId: hud.id } }))
    .toThrow('must have the Pause role')
  const orphaned = { ...persisted, uiScreens: [hud] }
  expect(() => assertGameProject(orphaned)).not.toThrow()
  const cleared = applyGameSettings(orphaned, game.id, { ...draft, settings: { ...settings, pauseScreenId: undefined } })
  expect(cleared.games[0].settings).not.toHaveProperty('pauseScreenId')
  expect(cleared.games[0].settings?.hudScreenId).toBe(hud.id)
})
