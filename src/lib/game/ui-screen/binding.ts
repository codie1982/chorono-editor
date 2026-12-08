import type { GameDataField, GameDataSnapshot } from '../data/gameData'
import type { SceneParameter, SceneParameterValue } from '../../types'
import { gameHudHealth, gameHudHealthDisplay } from '../hud/gameHudPresentation'
import type { GameFrame } from '../runtime/GameSession'
import { isGameSourceId, isGameSourceName } from '../sourceValidation'
import type { EntityDefinition } from '../types'
import { describeGameUiScreenButtonIssue, resolveGameUiScreenButtons } from './interaction'
import { GAME_UI_SCREEN_ROLES, type GameHudCompositionLink, type GameUiScreenElement, type GameUiScreenParameterBinding,
  type GameUiScreenRole, type GameUiScreenV1 } from './types'
import { resolveGameUiScreenVisualLink } from './visualLink'
import { assertGameHudPortBindings, describeGameHudPortIssue, type MotionHudSource } from './motionHudBindings'

/** A linked 2D source contributes the parameter identities visible in its
 * retained revision. The caller owns the rest of the source and its lifetime. */
export interface GameUiScreenCompositionSource extends MotionHudSource {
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
export function gameUiScreenParameterCandidates(source?: GameUiScreenCompositionSource, type: GameDataField['type'] = 'number'): SceneParameter[] {
  const parameters = source?.parameters ?? []
  const counts = new Map<string, number>()
  for (const parameter of parameters) counts.set(parameter.id, (counts.get(parameter.id) ?? 0) + 1)
  return parameters.filter(parameter => counts.get(parameter.id) === 1 && isGameSourceName(parameter.id)
    && parameter.type === type && typeof parameter.defaultValue === type
    && (type !== 'number' || Number.isFinite(parameter.defaultValue)))
}

/** Validate bounded Game bindings and one producer per 2D parameter. */
export function assertGameUiScreenDataBindings(link: GameHudCompositionLink): void {
  assertGameHudPortBindings(link)
  if (link.dataBindings === undefined) return
  if (!Array.isArray(link.dataBindings) || link.dataBindings.length > 64) throw new Error('Invalid HUD Game Data bindings.')
  const targets = new Set(link.parameterBinding ? [link.parameterBinding.parameterId] : [])
  for (const binding of link.dataBindings) {
    if (!binding || !isGameSourceId(binding.fieldId) || !isGameSourceName(binding.parameterId) || targets.has(binding.parameterId)
      || binding.publishedType !== undefined && !['number', 'boolean', 'string'].includes(binding.publishedType)) {
      throw new Error('Choose one valid Game Data source per HUD parameter.')
    }
    targets.add(binding.parameterId)
  }
}

/** Report one linked layer's missing source or stale target, including all
 * stable identities so the same message can locate the edit and build issue. */
export function describeGameUiScreenElementIssue(screenId: string, element: GameUiScreenElement,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): string | undefined {
  const location = `UI Screen ${screenId} · Layer ${element.id}`
  try {
    const link = resolveGameUiScreenVisualLink(element, definitions)
    if (link) return describeGameUiScreenCompositionIssue(location, element.kind === 'composition' ? element : link,
      compositions.get(link.compositionId))
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return `${location}: ${error.message}`
  }
}

/** Resolve optional normalized parameter input against the retained 2D source
 * and use the caller's editable location in diagnostics. */
export function describeGameUiScreenCompositionIssue(location: string, link: GameHudCompositionLink,
  source: GameUiScreenCompositionSource | undefined, fields?: readonly GameDataField[]): string | undefined {
  if (!source) return `${location}: 2D composition ${link.compositionId} is missing.`
  const portIssue = describeGameHudPortIssue(link, source, fields)
  if (portIssue) return `${location}: ${portIssue}`
  const binding = link.parameterBinding
  if (binding && !gameUiScreenParameterCandidates(source).some(parameter => parameter.id === binding.parameterId)) {
    return `${location}: Choose one numeric parameter with a finite default in 2D composition ${link.compositionId}. Target ${binding.parameterId} is missing, ambiguous or incompatible.`
  }
  for (const row of link.dataBindings ?? []) {
    const field = fields?.find(candidate => candidate.id === row.fieldId)
    if (fields && !field) return `${location}: Missing Game Data field ${row.fieldId}.`
    const targets = field ? gameUiScreenParameterCandidates(source, field.type)
      : [...gameUiScreenParameterCandidates(source), ...gameUiScreenParameterCandidates(source, 'boolean'), ...gameUiScreenParameterCandidates(source, 'string')]
    if (!targets.some(parameter => parameter.id === row.parameterId)) {
      return `${location}: HUD parameter ${row.parameterId} in ${link.compositionId} is missing, ambiguous or incompatible.`
    }
  }
}

/** Report the first unresolved source link in serialized layer order. The
 * per-layer variant lets the Inspector highlight an individual target. */
export function describeGameUiScreenIssue(screen: GameUiScreenV1,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): string | undefined {
  for (const element of screen.elements) {
    if (element.kind === 'button' && !element.visible) continue
    const issue = (element.kind === 'button' && describeGameUiScreenButtonIssue(screen.id, screen.role, element))
      || describeGameUiScreenElementIssue(screen.id, element, compositions, definitions)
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
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  return resolveGameAssignedScreen(hudScreenId, screens, compositions, 'hud', definitions)
}

/** Validate the assigned Pause screen and its Resume control at its authored
 * size before preparing a world. Device cropping is tested again by the host. */
export function resolveGamePauseScreenForRun(pauseScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  const screen = resolveGameAssignedScreen(pauseScreenId, screens, compositions, 'pause', definitions)
  if (screen && !resolveGameUiScreenButtons(screen).some(({ element }) => element.action === 'resume')) {
    throw new Error(`UI Screen ${screen.id}: Add a visible Resume button inside the Pause screen.`)
  }
  return screen
}

/** Require an on-screen Start action so a first-time player can launch even
 * when the checkpoint backend reports no available Continue route. */
export function resolveGameMainMenuScreenForRun(mainMenuScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  const screen = resolveGameAssignedScreen(mainMenuScreenId, screens, compositions, 'main-menu', definitions)
  if (screen && !resolveGameUiScreenButtons(screen).some(({ element }) => element.action === 'startGame')) {
    throw new Error(`UI Screen ${screen.id}: Add a visible Start Game button inside the Main Menu screen.`)
  }
  return screen
}

/** Resolve optional artwork shown during preparation. Cancel is optional
 * because the host can provide its own cancellation control. */
export function resolveGameLoadingScreenForRun(loadingScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  return resolveGameAssignedScreen(loadingScreenId, screens, compositions, 'loading', definitions)
}

/** Validate Result before starting a session so the assigned screen always
 * exposes a visible path to retry or return to the menu. */
export function resolveGameResultScreenForRun(resultScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  const screen = resolveGameAssignedScreen(resultScreenId, screens, compositions, 'result', definitions)
  if (screen && resolveGameUiScreenButtons(screen).length === 0) {
    throw new Error(`UI Screen ${screen.id}: Add a visible Retry or Main Menu button inside the Result screen.`)
  }
  return screen
}

/** Share role and layer validation between the assigned screen routes. */
function resolveGameAssignedScreen(id: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, role: GameUiScreenRole,
  definitions?: readonly EntityDefinition[]): GameUiScreenV1 | undefined {
  if (id === undefined) return
  const screen = requireGameUiScreenRole(id, screens, role)
  const issue = describeGameUiScreenIssue(screen, compositions, definitions)
  if (issue) throw new Error(issue)
  return screen
}

/** Describe the same admission failure without throwing in editor feedback. */
export function describeGameHudScreenIssue(hudScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): string | undefined {
  try { resolveGameUiScreenForRun(hudScreenId, screens, compositions, definitions) }
  catch (error) { if (error instanceof Error) return error.message; throw error }
}

/** Return the same Pause-link failure to Game Settings without throwing. */
export function describeGamePauseScreenIssue(pauseScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): string | undefined {
  try { resolveGamePauseScreenForRun(pauseScreenId, screens, compositions, definitions) }
  catch (error) { if (error instanceof Error) return error.message; throw error }
}

/** Expose the Main Menu's Play diagnostics in Startup & Flow before launching. */
export function describeGameMainMenuScreenIssue(mainMenuScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): string | undefined {
  try { resolveGameMainMenuScreenForRun(mainMenuScreenId, screens, compositions, definitions) }
  catch (error) { if (error instanceof Error) return error.message; throw error }
}

/** Use Loading playback diagnostics in the Startup & Flow chooser. */
export function describeGameLoadingScreenIssue(loadingScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): string | undefined {
  try { resolveGameLoadingScreenForRun(loadingScreenId, screens, compositions, definitions) }
  catch (error) { if (error instanceof Error) return error.message; throw error }
}

/** Use Result playback diagnostics in the Startup & Flow chooser. */
export function describeGameResultScreenIssue(resultScreenId: string | undefined, screens: readonly GameUiScreenV1[] | undefined,
  compositions: ReadonlyMap<string, GameUiScreenCompositionSource>, definitions?: readonly EntityDefinition[]): string | undefined {
  try { resolveGameResultScreenForRun(resultScreenId, screens, compositions, definitions) }
  catch (error) { if (error instanceof Error) return error.message; throw error }
}

/** Optional presentation values for one completed tick or authoring sample. */
export interface GameUiScreenValues {
  readonly health?: number
  readonly healthRatio?: number
  readonly data?: GameDataSnapshot
}

/** Sample health input using the existing HUD's 100-point display scale.
 * A missing or non-finite reading selects the authored fallback. */
export function sampleGameUiScreenHealth(health?: number): GameUiScreenValues {
  if (health === undefined || !Number.isFinite(health)) return {}
  return { health, healthRatio: gameHudHealthDisplay(health).fraction }
}

/** Read the completed tick of the controlled player. A playerless level has
 * no health value even when the behavior runtime supplies its default. */
export function sampleGameUiScreenValues(frame?: Pick<GameFrame, 'actors' | 'health' | 'data'>): GameUiScreenValues {
  const values = sampleGameUiScreenHealth(gameHudHealth(frame))
  return frame?.data ? { ...values, data: frame.data } : values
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
  if (!element.parameterBinding && !element.dataBindings?.length) return
  const result = new Map<string, SceneParameterValue>()
  if (element.parameterBinding && values.healthRatio !== undefined) result.set(element.parameterBinding.parameterId, values.healthRatio)
  for (const { fieldId, parameterId } of element.dataBindings ?? []) {
    if (values.data && Object.hasOwn(values.data, fieldId)) result.set(parameterId, values.data[fieldId])
  }
  return result.size ? result : undefined
}
