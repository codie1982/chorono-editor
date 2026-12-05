import type { SceneParameter, SceneParameterValue } from '../../types'
import { gameHudHealth, gameHudHealthDisplay } from '../hud/gameHudPresentation'
import type { GameFrame } from '../runtime/GameSession'
import { isGameSourceName } from '../sourceValidation'
import { describeGameUiScreenButtonIssue, resolveGameUiScreenButtons } from './interaction'
import { GAME_UI_SCREEN_ROLES, type GameHudCompositionLink, type GameUiScreenElement, type GameUiScreenParameterBinding,
  type GameUiScreenRole, type GameUiScreenV1 } from './types'

/** A linked 2D source contributes the parameter identities visible in its
 * retained revision. The caller owns the rest of the source and its lifetime. */
export interface GameUiScreenCompositionSource {
  readonly parameters?: readonly SceneParameter[]
}

/** Accept a serialized binding with the same stable target and supported
 * normalized value for both a direct HUD source and a composition layer. */
export function isGameUiScreenParameterBinding(value: unknown): value is GameUiScreenParameterBinding {
  const binding = value as GameUiScreenParameterBinding | undefined
  return !!binding && typeof binding === 'object' && !Array.isArray(binding)
    && binding.source === 'player.health.ratio' && isGameSourceName(binding.parameterId)
}

/** List finite numeric parameters that can unambiguously receive a normalized
 * value. Scene Parameter min/max are preview slider ranges. */
export function gameUiScreenParameterCandidates(source?: GameUiScreenCompositionSource): SceneParameter[] {
  const parameters = source?.parameters ?? []
  const counts = new Map<string, number>()
  for (const parameter of parameters) counts.set(parameter.id, (counts.get(parameter.id) ?? 0) + 1)
  return parameters.filter(parameter => counts.get(parameter.id) === 1 && isGameSourceName(parameter.id)
    && parameter.type === 'number' && Number.isFinite(parameter.defaultValue))
}

/** Report one linked layer's missing source or stale target, including all
 * stable identities so the same message can locate the edit and build issue. */
export function describeGameUiScreenElementIssue(screenId: string, element: GameUiScreenElement,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>): string | undefined {
  if (element.kind !== 'composition') return
  return describeGameUiScreenCompositionIssue(`UI Screen ${screenId} · Layer ${element.id}`, element,
    compositions.get(element.compositionId))
}

/** Resolve optional normalized parameter input against the retained 2D source
 * and use the caller's editable location in diagnostics. */
export function describeGameUiScreenCompositionIssue(location: string, link: GameHudCompositionLink,
  source: GameUiScreenCompositionSource | undefined): string | undefined {
  if (!source) return `${location}: 2D composition ${link.compositionId} is missing.`
  const binding = link.parameterBinding
  if (binding && !gameUiScreenParameterCandidates(source).some(parameter => parameter.id === binding.parameterId)) {
    return `${location}: Choose one numeric parameter with a finite default in 2D composition ${link.compositionId}. Target ${binding.parameterId} is missing, ambiguous or incompatible.`
  }
}

/** Report the first unresolved source link in serialized layer order. The
 * per-layer variant lets the Inspector highlight an individual target. */
export function describeGameUiScreenIssue(screen: GameUiScreenV1,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>): string | undefined {
  for (const element of screen.elements) {
    const issue = element.kind === 'button' ? describeGameUiScreenButtonIssue(screen.id, screen.role, element)
      : describeGameUiScreenElementIssue(screen.id, element, compositions)
    if (issue) return issue
  }
}

/** Resolve the authored settings reference. Missing and retagged screens
 * remain editable source and report a specific error when selected or played. */
export function requireGameUiScreenRole(id: string, screens: readonly GameUiScreenV1[] | undefined, role: GameUiScreenRole): GameUiScreenV1 {
  const label = GAME_UI_SCREEN_ROLES[role]
  const screen = screens?.find(candidate => candidate.id === id)
  if (!screen) throw new Error(`Game Settings · ${label} Screen: UI Screen ${id} is missing.`)
  if (screen.role !== role) throw new Error(`Game Settings · ${label} Screen: UI Screen ${id} must have the ${label} role.`)
  return screen
}

/** Validate an optional screen against the pinned Game and composition
 * records for Play and Build. No reference is repaired or mutated. */
export function resolveGameUiScreenForRun(hudScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>): GameUiScreenV1 | undefined {
  return resolveGameAssignedScreen(hudScreenId, screens, compositions, 'hud')
}

/** Validate the assigned Pause screen and its Resume control at its authored
 * size before preparing a world. Device cropping is tested again by the host. */
export function resolveGamePauseScreenForRun(pauseScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>): GameUiScreenV1 | undefined {
  const screen = resolveGameAssignedScreen(pauseScreenId, screens, compositions, 'pause')
  if (screen && !resolveGameUiScreenButtons(screen).some(({ element }) => element.action === 'resume')) {
    throw new Error(`UI Screen ${screen.id}: Add a visible Resume button inside the Pause screen.`)
  }
  return screen
}

/** Share role and layer validation between the assigned screen routes. */
function resolveGameAssignedScreen(id: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, role: GameUiScreenRole): GameUiScreenV1 | undefined {
  if (id === undefined) return
  const screen = requireGameUiScreenRole(id, screens, role)
  const issue = describeGameUiScreenIssue(screen, compositions)
  if (issue) throw new Error(issue)
  return screen
}

/** Describe the same admission failure without throwing in editor feedback. */
export function describeGameHudScreenIssue(hudScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>): string | undefined {
  try { resolveGameUiScreenForRun(hudScreenId, screens, compositions) }
  catch (error) { if (error instanceof Error) return error.message; throw error }
}

/** Return the same Pause-link failure to Game Settings without throwing. */
export function describeGamePauseScreenIssue(pauseScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>): string | undefined {
  try { resolveGamePauseScreenForRun(pauseScreenId, screens, compositions) }
  catch (error) { if (error instanceof Error) return error.message; throw error }
}

/** Optional presentation values for one completed tick or authoring sample. */
export interface GameUiScreenValues {
  readonly health?: number
  readonly healthRatio?: number
}

/** Sample health input using the existing HUD's 100-point display scale.
 * A missing or non-finite reading selects the authored fallback. */
export function sampleGameUiScreenHealth(health?: number): GameUiScreenValues {
  if (health === undefined || !Number.isFinite(health)) return {}
  return { health, healthRatio: gameHudHealthDisplay(health).fraction }
}

/** Read the completed tick of the controlled player. A playerless level has
 * no health value even when the behavior runtime supplies its default. */
export function sampleGameUiScreenValues(frame?: Pick<GameFrame, 'actors' | 'health'>): GameUiScreenValues {
  return sampleGameUiScreenHealth(gameHudHealth(frame))
}

/** Read text with the existing Health display precision and authored fallback. */
export function gameUiScreenText(element: Extract<GameUiScreenElement, { kind: 'text' }>, values: GameUiScreenValues): string {
  return element.textBinding && values.health !== undefined ? gameHudHealthDisplay(values.health).value : element.text
}

/** Visible fraction of the already anchored shape, measured from its left edge. */
export function gameUiScreenFill(element: Extract<GameUiScreenElement, { kind: 'shape' }>, values: GameUiScreenValues): number {
  return element.fillBinding ? values.healthRatio ?? 1 : 1
}

/** Build a local 2D override keyed by the stable parameter ID. Leave the
 * source defaults in control when the screen has no live reading. */
export function gameUiScreenParameterValues(element: Extract<GameUiScreenElement, { kind: 'composition' }>,
  values: GameUiScreenValues): ReadonlyMap<string, SceneParameterValue> | undefined {
  if (element.parameterBinding && values.healthRatio !== undefined) {
    return new Map([[element.parameterBinding.parameterId, values.healthRatio]])
  }
}
