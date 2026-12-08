import { assertGameDataFields, type GameDataField } from '../data/gameData'
import { createBuildInfo } from '../../version/createBuildInfo'
import { assertGameHud, sameGameHud, type GameHudSourceV1 } from '../hud/gameHud'
import { assertGameInputMap, sameGameInputMap, type GameInputMap } from '../input/gameInputMap'
import { isGameLevelProfile, resolveGameLevelProfile } from '../levelProfile'
import { assertGameSideScrollerPhysics, DEFAULT_GAME_SIDE_SCROLLER_PHYSICS } from '../physics2d'
import { createEmptyGameProject } from '../project'
import { isGameSourceId } from '../sourceValidation'
import type { GameDefinition, GameLevelProfile, GameProjectSourceV1, GameSideScrollerPhysics2D, Level } from '../types'
import { assertGameUiScreenDataBindings, isGameUiScreenParameterBinding, requireGameUiScreenRole } from '../ui-screen/binding'
import type { GameHudCompositionLink } from '../ui-screen/types'
import { assertGameEntryFlow, createGameEntryFlow, gameEntryFlowTarget, gameEntryLevelId, gameEntrySpawnIssue, retargetGameEntryFlow, type GameEntryFlowV1 } from './gameEntryFlow'
import { gameMetadataIssue, sameGameMetadata, type GameMetadata } from './gameMetadata'

export type { GameHudCompositionLink } from '../ui-screen/types'

export const GAME_DISPLAY_SCALING = ['fit', 'fill', 'stretch', 'integer'] as const
export const GAME_DISPLAY_MAX = 8192

/** Design pixels for rendering and input mapping. Level coordinates and the
 * temporary preview frame have their own dimensions. */
export interface GameDisplaySettings {
  readonly width: number
  readonly height: number
  readonly scaling: typeof GAME_DISPLAY_SCALING[number]
}

export const GAME_DISPLAY_PRESETS = [
  { id: 'landscape', label: '16:9 Landscape', width: 1920, height: 1080 },
  { id: 'portrait', label: '9:16 Portrait', width: 1080, height: 1920 },
  { id: 'square', label: '1:1 Square', width: 1080, height: 1080 },
  { id: 'classic', label: '4:3 Classic', width: 1600, height: 1200 },
  { id: 'ultrawide', label: '21:9 Ultrawide', width: 2520, height: 1080 },
] as const

export const GAME_TEMPLATE_LABELS = { 'blank-2d': 'Blank 2D', 'top-down': 'Top Down', 'side-scroller': 'Side Scroller' } as const
export type GameTemplate = keyof typeof GAME_TEMPLATE_LABELS

/** Optional, versioned game defaults stored with the Game definition.
 * The runtime entry and package target are still owned by GameDefinition. */
export interface GameSettings {
  readonly data?: readonly GameDataField[]
  readonly schemaVersion: 1
  readonly template: GameTemplate
  readonly version: string
  readonly display: GameDisplaySettings
  /** Applies only when authoring a new level. Existing levels own their profile. */
  readonly defaultLevelProfile?: GameLevelProfile
  /** New levels inherit this value. Existing levels own their physics. */
  readonly defaultPhysics2d?: GameSideScrollerPhysics2D
  /** Device bindings applied to every level on the next Play. Omission reads the built-in controls. */
  readonly input?: GameInputMap
  /** Legacy screen-space presentation for controlled-player health. */
  readonly hud?: GameHudSourceV1
  /** Stable project-owned HUD UI Screen ID. The linked screen takes precedence over the legacy widget. */
  readonly hudScreenId?: string
  /** A 2D composition presented as the whole HUD on the next Play or Build. */
  readonly hudComposition?: GameHudCompositionLink
  /** Stable project-owned Pause UI Screen ID for the modal transport. */
  readonly pauseScreenId?: string
  /** Stable project-owned UI Screen ID presented before the Runtime Entry. */
  readonly mainMenuScreenId?: string
  /** Stable project-owned UI Screen ID shown while preparing a world. */
  readonly loadingScreenId?: string
  /** Stable project-owned UI Screen ID shown once the world has finished. */
  readonly resultScreenId?: string
  /** Legacy persisted key read during workspace migration. */
  readonly editorStartupLevelId?: string
  readonly metadata?: GameMetadata
}

export const DEFAULT_GAME_SETTINGS: GameSettings = Object.freeze({
  schemaVersion: 1,
  template: 'blank-2d',
  version: '1.0.0',
  display: Object.freeze({ width: GAME_DISPLAY_PRESETS[0].width, height: GAME_DISPLAY_PRESETS[0].height, scaling: 'fit' }),
})

export interface GameSetupRequest {
  name: string
  template: GameTemplate
  display: GameDisplaySettings
  buildProfile?: GameDefinition['buildProfile']
  defaultLevelProfile?: GameLevelProfile
  /** null is an explicit Top Down choice in the creation draft. */
  defaultPhysics2d?: GameSideScrollerPhysics2D | null
  input?: GameInputMap
}

export interface GameSettingsDraft {
  name: string
  entryLevelId: string
  entryFlow?: GameEntryFlowV1
  buildProfile?: GameDefinition['buildProfile']
  settings: GameSettings
  levelPhysics?: { levelId: string; physics2d?: GameSideScrollerPhysics2D }
}

/** Resolve immutable defaults for a legacy game while leaving its stored
 * definition and existing entry level untouched. */
export function gameSettingsFor(game?: GameDefinition): GameSettings {
  return game?.settings ?? DEFAULT_GAME_SETTINGS
}

/** Resolve the new-level default for an existing Game or an empty workspace. */
export function gameDefaultLevelProfile(game?: GameDefinition): GameLevelProfile {
  return resolveGameLevelProfile({ profile: game?.settings?.defaultLevelProfile })
}

/** Resolve the new game's initial and future level physics. An explicit
 * Top Down selection can override the starter template. */
export function gameSetupPhysics(request: GameSetupRequest): GameSideScrollerPhysics2D | undefined {
  if (request.defaultPhysics2d === null) return undefined
  return request.defaultPhysics2d ?? (request.template === 'side-scroller' ? DEFAULT_GAME_SIDE_SCROLLER_PHYSICS : undefined)
}

/** Compare two resolved 2D presets without depending on object identity. */
function sameGamePhysics(a: GameSideScrollerPhysics2D | undefined, b: GameSideScrollerPhysics2D | undefined): boolean {
  return a === b || (a?.kind === b?.kind && a?.gravityY === b?.gravityY && a?.maxFallSpeed === b?.maxFallSpeed)
}

/** Compare the selected source and optional data target without creating Undo
 * history for a reopened draft with equivalent values. */
function sameGameHudComposition(a?: GameHudCompositionLink, b?: GameHudCompositionLink): boolean {
  return a === b || (a?.compositionId === b?.compositionId && a?.parameterBinding?.source === b?.parameterBinding?.source
    && a?.parameterBinding?.parameterId === b?.parameterBinding?.parameterId && a?.dataBindings === b?.dataBindings
    && a?.eventBindings === b?.eventBindings && a?.commandBindings === b?.commandBindings)
}

/** Replace the authored level physics. Top Down deliberately serializes as
 * omission to preserve the existing Level contract. */
export function setGameLevelPhysics(level: Level, physics2d?: GameSideScrollerPhysics2D): Level {
  if (physics2d !== undefined) assertGameSideScrollerPhysics(physics2d)
  if (sameGamePhysics(level.physics2d, physics2d)) return level
  if (physics2d) return { ...level, physics2d: { ...physics2d } }
  const { physics2d: _sideScroller, ...planar } = level
  return planar
}

/** Remove editor-only startup metadata from a migrated or packaged Game without
 * rewriting its runtime entry or other source data. Legacy inputs remain intact. */
export function withoutLegacyGameEditorStartup(game: GameDefinition): GameDefinition {
  if (!game.settings || !('editorStartupLevelId' in game.settings)) return game
  const settings = { ...game.settings }
  delete settings.editorStartupLevelId
  return { ...game, settings }
}

/** Check the name shown in the wizard and also used by Game Settings. */
export function gameNameIssue(value: string): string | undefined {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120 || /[\u0000-\u001f\u007f]/.test(value)) {
    return 'Enter a game name between 1 and 120 characters.'
  }
}

/** Dimensions are bounded positive whole design pixels under every policy. */
export function gameDisplayIssue(value: GameDisplaySettings | undefined): string | undefined {
  if (!value || ![value.width, value.height].every(size => Number.isInteger(size) && size >= 1 && size <= GAME_DISPLAY_MAX)) {
    return `Enter a width and height between 1 and ${GAME_DISPLAY_MAX} pixels.`
  }
  if (!GAME_DISPLAY_SCALING.includes(value.scaling)) return 'Choose a supported scaling mode.'
}

/** Reuse Chorono's bounded semantic version validation for game releases. */
export function gameVersionIssue(value: string): string | undefined {
  try { createBuildInfo(value) }
  catch { return 'Enter a version such as 1.0.0.' }
}

/** Validate changes at the serialized workspace boundary. A missing startup
 * level remains repairable after deleting content, as with other links. */
export function assertGameSettings(input: unknown): asserts input is GameSettings {
  const settings = input as GameSettings | undefined
  if (!settings || settings.schemaVersion !== 1) throw new Error('Unsupported Game Settings version.')
  if (typeof settings.template !== 'string' || !Object.prototype.hasOwnProperty.call(GAME_TEMPLATE_LABELS, settings.template)) {
    throw new Error('Choose a supported game template.')
  }
  if (settings.defaultLevelProfile !== undefined && !isGameLevelProfile(settings.defaultLevelProfile)) {
    throw new Error('Choose a supported default Game level profile.')
  }
  if (settings.defaultPhysics2d !== undefined) assertGameSideScrollerPhysics(settings.defaultPhysics2d)
  if (settings.data !== undefined) assertGameDataFields(settings.data)
  if (settings.input !== undefined) assertGameInputMap(settings.input)
  if (settings.hud !== undefined) assertGameHud(settings.hud)
  if (settings.hudScreenId !== undefined && !isGameSourceId(settings.hudScreenId)) throw new Error('Invalid HUD Screen identity.')
  const hudComposition = settings.hudComposition
  if (hudComposition !== undefined) {
    if (!hudComposition || typeof hudComposition !== 'object' || Array.isArray(hudComposition)
      || !isGameSourceId(hudComposition.compositionId)) throw new Error('Invalid HUD 2D composition at hudComposition.compositionId.')
    assertGameUiScreenDataBindings(hudComposition)
    if (hudComposition.parameterBinding !== undefined && !isGameUiScreenParameterBinding(hudComposition.parameterBinding)) {
      throw new Error('Invalid HUD 2D parameter at hudComposition.parameterBinding.')
    }
  }
  if (settings.pauseScreenId !== undefined && !isGameSourceId(settings.pauseScreenId)) throw new Error('Invalid Pause Screen identity.')
  if (settings.mainMenuScreenId !== undefined && !isGameSourceId(settings.mainMenuScreenId)) throw new Error('Invalid Main Menu Screen identity.')
  if (settings.loadingScreenId !== undefined && !isGameSourceId(settings.loadingScreenId)) throw new Error('Invalid Loading Screen identity.')
  if (settings.resultScreenId !== undefined && !isGameSourceId(settings.resultScreenId)) throw new Error('Invalid Result Screen identity.')
  const issue = gameVersionIssue(settings.version) ?? gameDisplayIssue(settings.display) ?? gameMetadataIssue(settings.metadata)?.message
  if (issue) throw new Error(issue)
  if (settings.editorStartupLevelId !== undefined
    && (typeof settings.editorStartupLevelId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(settings.editorStartupLevelId))) {
    throw new Error('Invalid editor startup level.')
  }
}

/** Resolve the workspace's optional startup preference, then the runtime
 * destination and first available level. Older sources can supply the same
 * preference until they reach the workspace migration boundary. */
export function gameEditorStartupLevel(game: GameDefinition, levels: readonly Level[], workspaceLevelId?: string): string | undefined {
  const candidates = [workspaceLevelId ?? game.settings?.editorStartupLevelId, gameEntryLevelId(game), ...game.levelIds]
  return candidates.find(id => levels.some(level => level.id === id && game.levelIds.includes(level.id)))
}

/** Validate one authored package target against the currently supported union. */
function assertGameBuildProfile(profile: GameDefinition['buildProfile']): void {
  if (profile !== undefined && profile !== 'web' && profile !== 'mac-arm64') throw new Error('Choose a supported build target.')
}

/** Stage the game and the level produced by its template as one immutable
 * project command. Older draft content and shared definitions are retained. */
export function createConfiguredGame(source: GameProjectSourceV1 | undefined, request: GameSetupRequest,
  initialLevel: Level, gameId: string): GameProjectSourceV1 {
  const issue = gameNameIssue(request.name)
  if (issue) throw new Error(issue)
  assertGameBuildProfile(request.buildProfile)
  const physics2d = gameSetupPhysics(request)
  const settings: GameSettings = {
    ...DEFAULT_GAME_SETTINGS, template: request.template, display: { ...request.display },
    ...(request.defaultLevelProfile !== undefined && { defaultLevelProfile: request.defaultLevelProfile }),
    ...(physics2d && { defaultPhysics2d: { ...physics2d } }),
    ...(request.input !== undefined && { input: request.input }),
  }
  assertGameSettings(settings)
  const game: GameDefinition = {
    id: gameId, name: request.name.trim(), levelIds: [initialLevel.id], entryLevelId: initialLevel.id,
    entryFlow: createGameEntryFlow(gameId, initialLevel.id),
    inputProfile: 'keyboard-touch', buildProfile: request.buildProfile, settings,
  }
  const original = source ?? createEmptyGameProject()
  const starter = setGameLevelPhysics(initialLevel, physics2d)
  const level = request.defaultLevelProfile === undefined ? starter : { ...starter, profile: request.defaultLevelProfile }
  return { ...original, games: [...original.games, game], levels: [...original.levels, level] }
}

/** Apply editable game defaults, runtime entry and any explicit level
 * physics edit atomically. The workspace applies its startup preference. */
export function applyGameSettings(source: GameProjectSourceV1, gameId: string, draft: GameSettingsDraft): GameProjectSourceV1 {
  const game = source.games.find(item => item.id === gameId)
  if (!game) throw new Error('The game was removed.')
  const issue = gameNameIssue(draft.name)
  if (issue) throw new Error(issue)
  assertGameSettings(draft.settings)
  assertGameBuildProfile(draft.buildProfile)
  const available = source.levels.filter(level => game.levelIds.includes(level.id))
  const entry = available.find(level => level.id === draft.entryLevelId)
  if (!entry) throw new Error('Choose a runtime entry level in this game.')
  const settings = gameSettingsFor(game)
  const defaultLevelProfile = draft.settings.defaultLevelProfile ?? settings.defaultLevelProfile
  const defaultPhysics2d = Object.prototype.hasOwnProperty.call(draft.settings, 'defaultPhysics2d')
    ? draft.settings.defaultPhysics2d : settings.defaultPhysics2d
  const input = Object.prototype.hasOwnProperty.call(draft.settings, 'input') ? draft.settings.input : settings.input
  const hud = Object.prototype.hasOwnProperty.call(draft.settings, 'hud') ? draft.settings.hud : settings.hud
  const hudScreenId = Object.hasOwn(draft.settings, 'hudScreenId') ? draft.settings.hudScreenId : settings.hudScreenId
  const hudComposition = Object.hasOwn(draft.settings, 'hudComposition') ? draft.settings.hudComposition : settings.hudComposition
  const pauseScreenId = Object.hasOwn(draft.settings, 'pauseScreenId') ? draft.settings.pauseScreenId : settings.pauseScreenId
  const mainMenuScreenId = Object.hasOwn(draft.settings, 'mainMenuScreenId') ? draft.settings.mainMenuScreenId : settings.mainMenuScreenId
  const loadingScreenId = Object.hasOwn(draft.settings, 'loadingScreenId') ? draft.settings.loadingScreenId : settings.loadingScreenId
  const resultScreenId = Object.hasOwn(draft.settings, 'resultScreenId') ? draft.settings.resultScreenId : settings.resultScreenId
  if (hudScreenId !== undefined && hudScreenId !== settings.hudScreenId) requireGameUiScreenRole(hudScreenId, source.uiScreens, 'hud')
  if (pauseScreenId !== undefined && pauseScreenId !== settings.pauseScreenId) requireGameUiScreenRole(pauseScreenId, source.uiScreens, 'pause')
  if (mainMenuScreenId !== undefined && mainMenuScreenId !== settings.mainMenuScreenId) requireGameUiScreenRole(mainMenuScreenId, source.uiScreens, 'main-menu')
  if (loadingScreenId !== undefined && loadingScreenId !== settings.loadingScreenId) requireGameUiScreenRole(loadingScreenId, source.uiScreens, 'loading')
  if (resultScreenId !== undefined && resultScreenId !== settings.resultScreenId) requireGameUiScreenRole(resultScreenId, source.uiScreens, 'result')
  let levels = source.levels
  if (draft.levelPhysics) {
    const owner = available.find(level => level.id === draft.levelPhysics?.levelId)
    if (!owner) throw new Error('Choose a level in this game to edit its physics.')
    const updated = setGameLevelPhysics(owner, draft.levelPhysics.physics2d)
    if (updated !== owner) levels = source.levels.map(level => level === owner ? updated : level)
  }
  let entryFlow = draft.entryFlow ?? game.entryFlow
  if (draft.entryFlow === undefined && draft.entryLevelId !== gameEntryLevelId(game)) {
    entryFlow = entryFlow ? retargetGameEntryFlow(entryFlow, draft.entryLevelId) : createGameEntryFlow(gameId, draft.entryLevelId)
  }
  if (entryFlow !== undefined) {
    assertGameEntryFlow(entryFlow, gameId)
    if (gameEntryFlowTarget(entryFlow) !== draft.entryLevelId) throw new Error('Choose the Load Level node destination in Startup & Flow.')
    const spawnIssue = gameEntrySpawnIssue(entryFlow, entry)
    if (spawnIssue) throw new Error(spawnIssue)
  }
  if (settings.editorStartupLevelId === undefined
    && game.name === draft.name.trim() && game.entryLevelId === draft.entryLevelId && game.buildProfile === draft.buildProfile
    && game.entryFlow === entryFlow
    && settings.template === draft.settings.template && settings.version === draft.settings.version
    && gameDefaultLevelProfile(game) === (defaultLevelProfile ?? '2d')
    && sameGamePhysics(settings.defaultPhysics2d, defaultPhysics2d)
    && sameGameInputMap(settings.input, input)
    && sameGameHud(settings.hud, hud)
    && settings.hudScreenId === hudScreenId
    && sameGameHudComposition(settings.hudComposition, hudComposition)
    && settings.pauseScreenId === pauseScreenId
    && settings.mainMenuScreenId === mainMenuScreenId
    && settings.loadingScreenId === loadingScreenId && settings.resultScreenId === resultScreenId
    && settings.data === draft.settings.data
    && sameGameMetadata(settings.metadata, draft.settings.metadata)
    && settings.display.width === draft.settings.display.width && settings.display.height === draft.settings.display.height
    && settings.display.scaling === draft.settings.display.scaling) return levels === source.levels ? source : { ...source, levels }
  const nextSettings = {
    ...settings, ...draft.settings, display: { ...settings.display, ...draft.settings.display },
    ...(defaultLevelProfile !== undefined && { defaultLevelProfile }),
  }
  if (defaultPhysics2d) nextSettings.defaultPhysics2d = { ...defaultPhysics2d }
  else delete nextSettings.defaultPhysics2d
  if (input) nextSettings.input = input
  else delete nextSettings.input
  if (hud) nextSettings.hud = hud
  else delete nextSettings.hud
  if (hudScreenId !== undefined) nextSettings.hudScreenId = hudScreenId
  else delete nextSettings.hudScreenId
  if (hudComposition) {
    nextSettings.hudComposition = sameGameHudComposition(settings.hudComposition, hudComposition) ? settings.hudComposition
      : { ...hudComposition, ...(hudComposition.parameterBinding && { parameterBinding: { ...hudComposition.parameterBinding } }) }
  } else delete nextSettings.hudComposition
  if (pauseScreenId !== undefined) nextSettings.pauseScreenId = pauseScreenId
  else delete nextSettings.pauseScreenId
  if (mainMenuScreenId !== undefined) nextSettings.mainMenuScreenId = mainMenuScreenId
  else delete nextSettings.mainMenuScreenId
  if (loadingScreenId !== undefined) nextSettings.loadingScreenId = loadingScreenId
  else delete nextSettings.loadingScreenId
  if (resultScreenId !== undefined) nextSettings.resultScreenId = resultScreenId
  else delete nextSettings.resultScreenId
  const next = withoutLegacyGameEditorStartup({
    ...game, name: draft.name.trim(), entryLevelId: draft.entryLevelId, buildProfile: draft.buildProfile,
    ...(entryFlow && { entryFlow }),
    settings: nextSettings,
  })
  return { ...source, levels, games: source.games.map(item => item === game ? next : item) }
}
