import { isGameComponentFieldValue } from '../componentRegistry'
import { GAME_DISPLAY_SAFE_AREA_MAX } from '../render/gameDisplayTransform'
import { GAME_DISPLAY_MAX, gameDisplayIssue } from '../setup/gameSettings'
import { assertUniqueGameSourceRecords, isGameSourceId, isGameSourceName } from '../sourceValidation'
import { assertGameUiScreenDataBindings, isGameUiScreenParameterBinding } from './binding'
import { GAME_UI_SCREEN_ACTION_LABELS, GAME_UI_SCREEN_ANCHORS_X, GAME_UI_SCREEN_ANCHORS_Y, GAME_UI_SCREEN_ROLES,
  type GameUiScreenElement, type GameUiScreenV1 } from './types'

export const GAME_UI_SCREEN_SAFE_AREA_MAX = GAME_DISPLAY_SAFE_AREA_MAX
export const GAME_UI_SCREEN_POSITION_MAX = GAME_DISPLAY_MAX
export const GAME_UI_SCREEN_SIZE_MAX = GAME_DISPLAY_MAX
export const GAME_UI_SCREEN_FONT_MAX = 512
export const GAME_UI_SCREEN_TEXT_MAX = 2048
export const GAME_UI_SCREEN_TAB_ORDER_MAX = 100
export const GAME_UI_SCREEN_ACCESSIBLE_NAME_MAX = 120
export const GAME_UI_SCREEN_ELEMENT_LIMIT = 256
export const GAME_UI_SCREEN_LIMIT = 128

/** Bounded real design pixels allow fractional values without non-finite geometry. */
function inRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

/** Admit a layer's frame and style before a command can publish it. */
export function assertGameUiScreenElement(element: GameUiScreenElement): void {
  const invalid = (field: string) => new Error(`Invalid UI Screen layer at ${element?.id ?? 'unknown'}.${field}.`)
  if (!element || !isGameSourceId(element.id) || !isGameSourceName(element.name)) throw invalid('name or identity')
  if (!inRange(element.x, -GAME_UI_SCREEN_POSITION_MAX, GAME_UI_SCREEN_POSITION_MAX)
    || !inRange(element.y, -GAME_UI_SCREEN_POSITION_MAX, GAME_UI_SCREEN_POSITION_MAX)) throw invalid('offset')
  if (!inRange(element.width, 1, GAME_UI_SCREEN_SIZE_MAX)
    || !inRange(element.height, 1, GAME_UI_SCREEN_SIZE_MAX)) throw invalid('size')
  if (!GAME_UI_SCREEN_ANCHORS_X.includes(element.anchorX) || !GAME_UI_SCREEN_ANCHORS_Y.includes(element.anchorY)) throw invalid('anchor')
  if (typeof element.safeArea !== 'boolean' || typeof element.visible !== 'boolean') throw invalid('visibility or safe area')
  if (!isGameComponentFieldValue('shape2d.color', element.color)) throw invalid('color')
  if ('textBinding' in element && element.textBinding !== undefined
    && (element.kind !== 'text' || element.textBinding !== 'player.health')) throw invalid('textBinding')
  if ('fillBinding' in element && element.fillBinding !== undefined
    && (element.kind !== 'shape' || element.fillBinding !== 'player.health.ratio')) throw invalid('fillBinding')
  if ('parameterBinding' in element && element.parameterBinding !== undefined) {
    if (element.kind !== 'composition' || !isGameUiScreenParameterBinding(element.parameterBinding)) throw invalid('parameterBinding')
  }
  if (element.kind === 'composition') assertGameUiScreenDataBindings(element)
  else if ('dataBindings' in element || 'eventBindings' in element || 'commandBindings' in element) throw invalid('Motion bindings')
  if ('hudCommandId' in element) throw invalid('runtime control')
  if ('action' in element && element.action !== undefined
    && (element.kind !== 'button' || element.action === 'hudCommand' || typeof element.action !== 'string'
      || !Object.hasOwn(GAME_UI_SCREEN_ACTION_LABELS, element.action))) {
    throw invalid('action')
  }
  if ('visualDefinitionId' in element && element.visualDefinitionId !== undefined
    && (element.kind !== 'button' || !isGameSourceId(element.visualDefinitionId))) throw invalid('visualDefinitionId')
  if (element.kind === 'text' || element.kind === 'button') {
    if (typeof element.text !== 'string' || element.text.length > GAME_UI_SCREEN_TEXT_MAX) throw invalid('text')
    if (!inRange(element.fontSize, 1, GAME_UI_SCREEN_FONT_MAX)) throw invalid('fontSize')
    if (element.kind === 'button') {
      if (!isGameComponentFieldValue('shape2d.color', element.textColor)) throw invalid('textColor')
      if (typeof element.accessibleName !== 'string' || element.accessibleName.length > GAME_UI_SCREEN_ACCESSIBLE_NAME_MAX
        || /[\u0000-\u001f\u007f]/.test(element.accessibleName)) throw invalid('accessibleName')
      if (!Number.isInteger(element.tabOrder) || !inRange(element.tabOrder, 0, GAME_UI_SCREEN_TAB_ORDER_MAX)) throw invalid('tabOrder')
    }
  } else if (element.kind === 'shape') {
    if (element.shape !== 'rectangle' && element.shape !== 'ellipse') throw invalid('shape')
  } else if (element.kind === 'composition') {
    if (!isGameComponentFieldValue('visual2d.compositionId', element.compositionId)) throw invalid('compositionId')
  } else throw invalid('kind')
}

/** Validate a serialized screen and all its local identities. Source fields
 * outside the v1 layout contract stay untouched. */
export function assertGameUiScreen(screen: GameUiScreenV1): void {
  const invalid = (field: string) => new Error(`Invalid UI Screen at ${screen?.id ?? 'unknown'}.${field}.`)
  if (!screen || screen.version !== 1 || !isGameSourceId(screen.id)) throw invalid('version or identity')
  if (!isGameSourceName(screen.name) || !Object.hasOwn(GAME_UI_SCREEN_ROLES, screen.role)) throw invalid('name or role')
  const displayIssue = gameDisplayIssue(screen.display)
  if (displayIssue) throw new Error(`Invalid UI Screen display in ${screen.id}. ${displayIssue}`)
  const insets = screen.safeArea
  if (!insets || ![insets.left, insets.top, insets.right, insets.bottom].every(value =>
    inRange(value, 0, GAME_UI_SCREEN_SAFE_AREA_MAX))) throw invalid('safeArea')
  assertUniqueGameSourceRecords(screen.elements, GAME_UI_SCREEN_ELEMENT_LIMIT, 'UI Screen layer')
  for (const element of screen.elements) assertGameUiScreenElement(element)
}

/** Admit the optional project-wide source list at the portable file boundary. */
export function assertGameUiScreens(screens: readonly GameUiScreenV1[]): void {
  assertUniqueGameSourceRecords(screens, GAME_UI_SCREEN_LIMIT, 'UI Screen')
  for (const screen of screens) assertGameUiScreen(screen)
}
