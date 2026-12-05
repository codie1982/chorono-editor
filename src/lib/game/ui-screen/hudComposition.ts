import type { Composition } from '../../types'
import { gameDisplayIssue, type GameSettings } from '../setup/gameSettings'
import type { EntityDefinition } from '../types'
import { createGameUiScreen, createGameUiScreenElement } from './authoring'
import { describeGameUiScreenCompositionIssue, resolveGameUiScreenForRun, type GameUiScreenCompositionSource } from './binding'
import type { GameHudCompositionLink, GameUiScreenV1 } from './types'

/** The source owns the HUD canvas's design dimensions and data parameters. */
export interface GameHudCompositionSource extends GameUiScreenCompositionSource {
  readonly composition: Pick<Composition, 'width' | 'height'>
}

const location = 'Game Settings · HUD composition'

/** Report a missing source, unsupported canvas size or stale parameter at its
 * editable Game Settings location. The saved link remains available to repair. */
export function describeGameHudCompositionIssue(link: GameHudCompositionLink | undefined,
  compositions: ReadonlyMap<string, GameHudCompositionSource>): string | undefined {
  if (!link) return
  const source = compositions.get(link.compositionId)
  const issue = describeGameUiScreenCompositionIssue(location, link, source)
  if (!source || issue) return issue
  const { width, height } = source.composition
  const displayIssue = gameDisplayIssue({ width, height, scaling: 'fit' })
  if (displayIssue) return `${location}: 2D composition ${link.compositionId}. ${displayIssue}`
}

/** Prefer the selected 2D composition, then the authored HUD Screen. Present
 * the full 2D canvas in source design pixels using the Game's scaling policy.
 * Center anchors keep the origin fixed in a symmetric Fill crop. This adapter
 * is a transient screen for the shared painter and is never saved as an asset. */
export function resolveGameHudForRun(settings: Pick<GameSettings, 'hudComposition' | 'hudScreenId' | 'display'> | undefined,
  screens: readonly GameUiScreenV1[] | undefined, compositions: ReadonlyMap<string, GameHudCompositionSource>,
  definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  if (!settings?.hudComposition) return resolveGameUiScreenForRun(settings?.hudScreenId, screens, compositions, definitions)
  const link = settings.hudComposition
  const issue = describeGameHudCompositionIssue(link, compositions)
  if (issue) throw new Error(issue)
  const { width, height } = compositions.get(link.compositionId)!.composition
  const screen = createGameUiScreen('linked-hud', 'HUD', 'hud', { width, height, scaling: settings.display.scaling })
  const element = createGameUiScreenElement('hud-source', 'composition', link.compositionId)
  return { ...screen, safeArea: { top: 0, right: 0, bottom: 0, left: 0 }, elements: [
    { ...element, width, height, anchorX: 'center', anchorY: 'center', safeArea: false,
      ...(link.parameterBinding && { parameterBinding: { ...link.parameterBinding } }) },
  ] }
}
