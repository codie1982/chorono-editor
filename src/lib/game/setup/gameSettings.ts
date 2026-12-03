import { createBuildInfo } from '../../version/createBuildInfo'
import { createEmptyGameProject } from '../project'
import type { GameDefinition, GameProjectSourceV1, Level } from '../types'
import { gameMetadataIssue, sameGameMetadata, type GameMetadata } from './gameMetadata'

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

export type GameTemplate = 'blank-2d' | 'top-down'

/** Optional, versioned game defaults stored with the Game definition.
 * The runtime entry and package target are still owned by GameDefinition. */
export interface GameSettings {
  readonly schemaVersion: 1
  readonly template: GameTemplate
  readonly version: string
  readonly display: GameDisplaySettings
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
}

export interface GameSettingsDraft {
  name: string
  entryLevelId: string
  buildProfile?: GameDefinition['buildProfile']
  settings: GameSettings
}

/** Resolve immutable defaults for a legacy game while leaving its stored
 * definition and existing entry level untouched. */
export function gameSettingsFor(game?: GameDefinition): GameSettings {
  return game?.settings ?? DEFAULT_GAME_SETTINGS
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
  if (settings.template !== 'blank-2d' && settings.template !== 'top-down') throw new Error('Choose a supported game template.')
  const issue = gameVersionIssue(settings.version) ?? gameDisplayIssue(settings.display) ?? gameMetadataIssue(settings.metadata)?.message
  if (issue) throw new Error(issue)
  if (settings.editorStartupLevelId !== undefined
    && (typeof settings.editorStartupLevelId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(settings.editorStartupLevelId))) {
    throw new Error('Invalid editor startup level.')
  }
}

/** Resolve the configured editor startup level, then the runtime entry and
 * finally another available level. Reading this does not edit any level. */
export function gameEditorStartupLevel(game: GameDefinition, levels: readonly Level[]): string | undefined {
  const candidates = [game.settings?.editorStartupLevelId, game.entryLevelId, ...game.levelIds]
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
  const settings: GameSettings = {
    ...DEFAULT_GAME_SETTINGS, template: request.template, display: { ...request.display },
    editorStartupLevelId: initialLevel.id,
  }
  assertGameSettings(settings)
  const game: GameDefinition = {
    id: gameId, name: request.name.trim(), levelIds: [initialLevel.id], entryLevelId: initialLevel.id,
    inputProfile: 'keyboard-touch', buildProfile: request.buildProfile, settings,
  }
  const original = source ?? createEmptyGameProject()
  return { ...original, games: [...original.games, game], levels: [...original.levels, initialLevel] }
}

/** Apply editable game defaults without moving or rewriting any level. Both
 * entry references are resolved against the current command snapshot. */
export function applyGameSettings(source: GameProjectSourceV1, gameId: string, draft: GameSettingsDraft): GameProjectSourceV1 {
  const game = source.games.find(item => item.id === gameId)
  if (!game) throw new Error('The game was removed.')
  const issue = gameNameIssue(draft.name)
  if (issue) throw new Error(issue)
  assertGameSettings(draft.settings)
  assertGameBuildProfile(draft.buildProfile)
  const available = source.levels.filter(level => game.levelIds.includes(level.id))
  if (!available.some(level => level.id === draft.entryLevelId)) throw new Error('Choose a runtime entry level in this game.')
  if (draft.settings.editorStartupLevelId && !available.some(level => level.id === draft.settings.editorStartupLevelId)) {
    throw new Error('Choose an editor startup level in this game.')
  }
  const settings = gameSettingsFor(game)
  if (game.name === draft.name.trim() && game.entryLevelId === draft.entryLevelId && game.buildProfile === draft.buildProfile
    && settings.template === draft.settings.template && settings.version === draft.settings.version
    && settings.editorStartupLevelId === draft.settings.editorStartupLevelId
    && sameGameMetadata(settings.metadata, draft.settings.metadata)
    && settings.display.width === draft.settings.display.width && settings.display.height === draft.settings.display.height
    && settings.display.scaling === draft.settings.display.scaling) return source
  const next: GameDefinition = {
    ...game, name: draft.name.trim(), entryLevelId: draft.entryLevelId, buildProfile: draft.buildProfile,
    settings: { ...settings, ...draft.settings, display: { ...settings.display, ...draft.settings.display } },
  }
  return { ...source, games: source.games.map(item => item === game ? next : item) }
}
