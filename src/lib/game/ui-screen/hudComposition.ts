import type { GameDataField } from '../data/gameData'
import type { Composition } from '../../types'
import { DEFAULT_GAME_SETTINGS, gameDisplayIssue, type GameSettings } from '../setup/gameSettings'
import type { EntityDefinition, Level } from '../types'
import type { GameHudSourceV1 } from '../hud/gameHud'
import { createGameUiScreen, createGameUiScreenElement } from './authoring'
import { describeGameUiScreenCompositionIssue, resolveGameUiScreenForRun, type GameUiScreenCompositionSource } from './binding'
import type { GameHudCompositionLink, GameUiScreenV1 } from './types'
import { resolveMotionHudControls } from './motionHudControls'

/** The source owns the HUD canvas's design dimensions and data parameters. */
export interface GameHudCompositionSource extends GameUiScreenCompositionSource {
  readonly composition: Pick<Composition, 'width' | 'height'>
}

/** Resolved HUD for one world. Only authored screen IDs belong to the package
 * closure. A direct Motion composition resolves to a transient screen. */
export interface GameLevelHud {
  readonly screen?: GameUiScreenV1
  readonly legacy?: GameHudSourceV1
  readonly authoredScreenId?: string
}

/** Resolve an explicit Level HUD first. A broken override has a repairable
 * Level location. An omitted override inherits the full Game HUD choice. */
export function resolveGameLevelHud(level: Pick<Level, 'id' | 'hudScreenId'>, settings: GameSettings | undefined,
  screens: readonly GameUiScreenV1[] | undefined, compositions: ReadonlyMap<string, GameHudCompositionSource>,
  definitions?: readonly EntityDefinition[]): GameLevelHud {
  if (level.hudScreenId !== undefined) {
    try {
      const screen = resolveGameHudForRun({ ...settings, hudScreenId: level.hudScreenId, hudComposition: undefined,
        display: settings?.display ?? DEFAULT_GAME_SETTINGS.display }, screens, compositions, definitions)
      return { screen, authoredScreenId: level.hudScreenId }
    } catch (error) {
      throw new Error(`Level ${level.id} · HUD: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const screen = resolveGameHudForRun(settings, screens, compositions, definitions)
  return { screen, legacy: screen ? undefined : settings?.hud, authoredScreenId: settings?.hudComposition ? undefined : settings?.hudScreenId }
}

const location = 'Game Settings · HUD composition'

/** Report a missing source, unsupported canvas size or stale parameter at its
 * editable Game Settings location. The saved link remains available to repair. */
export function describeGameHudCompositionIssue(link: GameHudCompositionLink | undefined,
  compositions: ReadonlyMap<string, GameHudCompositionSource>, fields?: readonly GameDataField[]): string | undefined {
  if (!link) return
  const source = compositions.get(link.compositionId)
  const issue = describeGameUiScreenCompositionIssue(location, link, source, fields)
  if (!source || issue) return issue
  const { width, height } = source.composition
  const displayIssue = gameDisplayIssue({ width, height, scaling: 'fit' })
  if (displayIssue) return `${location}: 2D composition ${link.compositionId}. ${displayIssue}`
}

/** Prefer the selected 2D composition, then the authored HUD Screen. Present
 * the full 2D canvas in source design pixels using the Game's scaling policy.
 * Center anchors keep the origin fixed in a symmetric Fill crop. This adapter
 * is a transient screen for the shared painter and is never saved as an asset. */
export function resolveGameHudForRun(settings: Pick<GameSettings, 'hudComposition' | 'hudScreenId' | 'display' | 'data'> | undefined,
  screens: readonly GameUiScreenV1[] | undefined, compositions: ReadonlyMap<string, GameHudCompositionSource>,
  definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  if (!settings?.hudComposition) {
    const screen = resolveGameUiScreenForRun(settings?.hudScreenId, screens, compositions, definitions)
    for (const layer of screen?.elements ?? []) {
      if (layer.kind !== 'composition' || !layer.visible) continue
      const issue = describeGameUiScreenCompositionIssue(`UI Screen ${screen!.id} · Layer ${layer.id}`, layer,
        compositions.get(layer.compositionId), settings?.data ?? [])
      if (issue) throw new Error(issue)
    }
    return screen && resolveMotionHudControls(screen, compositions)
  }
  const link = settings.hudComposition
  const issue = describeGameHudCompositionIssue(link, compositions, settings.data ?? [])
  if (issue) throw new Error(issue)
  const { width, height } = compositions.get(link.compositionId)!.composition
  const screen = createGameUiScreen('linked-hud', 'HUD', 'hud', { width, height, scaling: settings.display.scaling })
  const element = createGameUiScreenElement('hud-source', 'composition', link.compositionId)
  return resolveMotionHudControls({ ...screen, safeArea: { top: 0, right: 0, bottom: 0, left: 0 }, elements: [
    { ...element, ...link, width, height, anchorX: 'center', anchorY: 'center', safeArea: false },
  ] }, compositions)
}
