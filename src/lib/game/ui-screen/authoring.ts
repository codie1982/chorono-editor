import { withGameLibraryFolder, withoutGameLibraryFolder } from '../libraryFolders'
import type { GameDisplayInsets } from '../render/gameDisplayTransform'
import { DEFAULT_GAME_SETTINGS, type GameDisplaySettings } from '../setup/gameSettings'
import type { EntityDefinition, GameProjectSourceV1 } from '../types'
import type { GameUiScreenButton, GameUiScreenElement, GameUiScreenRole, GameUiScreenV1 } from './types'
import { assertGameUiScreen, assertGameUiScreenElement, GAME_UI_SCREEN_ELEMENT_LIMIT, GAME_UI_SCREEN_LIMIT } from './validation'
import { gameUiScreenVisualDefinition } from './visualLink'

export const GAME_UI_SCREEN_DEFAULT_SAFE_AREA: GameDisplayInsets = Object.freeze({
  top: 0.05,
  right: 0.05,
  bottom: 0.05,
  left: 0.05,
})

/** Seed an empty reusable screen with the chosen display and stable identity.
 * The input display is copied so later changes to Game Settings cannot move
 * screen layers. Identity and name are checked when committing the document. */
export function createGameUiScreen(id: string, name: string, role: GameUiScreenRole,
  display: GameDisplaySettings = DEFAULT_GAME_SETTINGS.display): GameUiScreenV1 {
  return { version: 1, id, name: name.trim(), role, display: { ...display },
    safeArea: GAME_UI_SCREEN_DEFAULT_SAFE_AREA, elements: [] }
}

/** Seed one editable layer in design pixels. A linked layer requires its
 * source composition ID. Callers allocate the local ID and commit once. */
export function createGameUiScreenElement<K extends 'text' | 'shape' | 'button'>(id: string, kind: K): Extract<GameUiScreenElement, { kind: K }>
export function createGameUiScreenElement(id: string, kind: 'composition', compositionId: string): Extract<GameUiScreenElement, { kind: 'composition' }>
export function createGameUiScreenElement(id: string, kind: GameUiScreenElement['kind'], compositionId?: string): GameUiScreenElement {
  const base = {
    id, x: 0, y: 0, width: 250, height: 68, anchorX: 'left', anchorY: 'top', safeArea: true, visible: true,
  } as const
  if (kind === 'composition') {
    if (!compositionId) throw new Error('Choose a 2D composition.')
    return { ...base, kind, name: '2D composition', color: '#e8eef9', compositionId }
  }
  if (kind === 'button') {
    return { ...base, kind, name: 'Button', color: '#245ca4', text: 'Button', fontSize: 34,
      textColor: '#edf5ff', accessibleName: '', tabOrder: 0 }
  }
  return kind === 'text'
    ? { ...base, kind, name: 'Text', color: '#e8eef9', text: 'New text', fontSize: 28 }
    : { ...base, kind, name: 'Shape', color: '#55c6af', shape: 'rectangle' }
}

/** Make one independently editable button from an imported Game asset. Its
 * label defaults to the card name and the artwork stays linked by definition. */
export function createGameUiScreenVisualButton(id: string, definition: EntityDefinition, name = definition.name): GameUiScreenButton {
  if (!gameUiScreenVisualDefinition(definition)) throw new Error('Choose an imported 2D Motion layer or composition.')
  const element: GameUiScreenButton = {
    ...createGameUiScreenElement(id, 'button'), name, accessibleName: name, text: '', visualDefinitionId: definition.id,
  }
  assertGameUiScreenElement(element)
  return element
}

/** Insert or update a document by stable ID, with optional folder placement
 * in the same immutable project snapshot. Reusing the saved record and folder
 * returns the original source. Report invalid source before publishing edits. */
export function putGameUiScreen(project: GameProjectSourceV1, screen: GameUiScreenV1, folder?: string): GameProjectSourceV1 {
  const screens = project.uiScreens ?? []
  const index = screens.findIndex(item => item.id === screen.id)
  if (screens[index] === screen) return withGameLibraryFolder(project, 'ui-screen', screen.id, folder)
  assertGameUiScreen(screen)
  if (index === -1 && screens.length >= GAME_UI_SCREEN_LIMIT) throw new Error('The project has reached its UI Screen limit.')
  const uiScreens = index < 0 ? [...screens, screen] : screens.map((item, i) => i === index ? screen : item)
  return withGameLibraryFolder({ ...project, uiScreens }, 'ui-screen', screen.id, folder)
}

/** Remove one document and its folder link together. Absent IDs keep the same
 * project snapshot. Other Game and library records retain their identities. */
export function removeGameUiScreen(project: GameProjectSourceV1, id: string): GameProjectSourceV1 {
  if (!project.uiScreens?.some(screen => screen.id === id)) return project
  return withoutGameLibraryFolder({ ...project, uiScreens: project.uiScreens.filter(screen => screen.id !== id) }, 'ui-screen', id)
}

/** Append a new layer to the front or replace by ID in place. The operation
 * is immutable and validates the changed layer without evaluating device state. */
export function putGameUiScreenElement(screen: GameUiScreenV1, element: GameUiScreenElement): GameUiScreenV1 {
  const index = screen.elements.findIndex(item => item.id === element.id)
  if (screen.elements[index] === element) return screen
  assertGameUiScreenElement(element)
  if (index === -1 && screen.elements.length >= GAME_UI_SCREEN_ELEMENT_LIMIT) throw new Error('The UI Screen has reached its layer limit.')
  const elements = index < 0 ? [...screen.elements, element] : screen.elements.map((item, i) => i === index ? element : item)
  return { ...screen, elements }
}

/** Remove a layer by stable ID while leaving the relative paint order intact. */
export function removeGameUiScreenElement(screen: GameUiScreenV1, id: string): GameUiScreenV1 {
  if (!screen.elements.some(element => element.id === id)) return screen
  return { ...screen, elements: screen.elements.filter(element => element.id !== id) }
}

/** Move a layer one position within back-to-front order. A boundary or missing
 * ID returns the original screen, so the caller need not record an undo step. */
export function orderGameUiScreenElement(screen: GameUiScreenV1, id: string, direction: -1 | 1): GameUiScreenV1 {
  const index = screen.elements.findIndex(element => element.id === id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= screen.elements.length) return screen
  const elements = [...screen.elements]
  elements[index] = screen.elements[target]
  elements[target] = screen.elements[index]
  return { ...screen, elements }
}
