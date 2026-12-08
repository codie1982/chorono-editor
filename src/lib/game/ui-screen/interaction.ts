import type { PathBounds } from '../../geometry/computePathBounds'
import { visibleGameDesignBounds, type GameDisplaySize } from '../render/gameDisplayTransform'
import { resolveGameUiScreenLayout } from './layout'
import type { GameUiScreenAction, GameUiScreenActionAvailability, GameUiScreenButton, GameUiScreenRole, GameUiScreenV1 } from './types'

const actionsByRole: Readonly<Record<GameUiScreenRole, readonly GameUiScreenAction[]>> = {
  hud: ['pause'],
  'main-menu': ['startGame', 'continueGame'],
  loading: ['cancelLoad'],
  pause: ['resume'],
  result: ['retryGame', 'mainMenu'],
}

/** List the production actions available to one screen role. */
export function gameUiScreenActionsForRole(role: GameUiScreenRole): readonly GameUiScreenAction[] {
  return actionsByRole[role]
}

/** Pending validation disables Continue. A launch in progress leaves only
 * its cancellable operation available until the host publishes a result. */
export function gameUiScreenActionEnabled(action: GameUiScreenAction, availability?: GameUiScreenActionAvailability): boolean {
  if (action === 'cancelLoad') return availability?.canCancelLoad === true
  return !availability?.busy && (action !== 'continueGame' || availability?.canContinue === true)
}

/** Use an author's accessibility label or the same text painted by the button. */
export function gameUiScreenButtonLabel(button: GameUiScreenButton): string {
  return button.accessibleName.trim() || button.text.trim()
}

/** Describe an actionable authoring or preflight issue at its source layer.
 * Hidden layers may retain unfinished bindings without affecting Play. */
export function describeGameUiScreenButtonIssue(screenId: string, role: GameUiScreenRole, button: GameUiScreenButton): string | undefined {
  if (!button.visible) return
  const location = `UI Screen ${screenId} · Layer ${button.id}`
  if (!gameUiScreenButtonLabel(button)) return `${location}: Add button text or an accessible name.`
  if (!button.action) return `${location}: Choose a Game Flow action for this Button.`
  if (!gameUiScreenActionsForRole(role).includes(button.action) && !(role === 'hud' && button.hudCommandId && button.action === 'hudCommand')) {
    return `${location}: Game Flow action ${button.action} is unavailable for this screen role.`
  }
}

/** Visible device-space bounds of an admitted control and its authored paint
 * order. Buttons later in the source win pointer overlap with other buttons. */
export interface GameUiScreenButtonRegion {
  readonly element: GameUiScreenButton & { readonly action: GameUiScreenAction }
  readonly bounds: Readonly<PathBounds>
  readonly zIndex: number
}

/** Resolve native hit and focus regions from the same layout used for painting.
 * Output bounds are clipped to the authored artboard and to the selected device
 * in CSS coordinates. Fully clipped layers own no tab stop or pointer target.
 * Tab order is ascending, with ties in original source order. */
export function resolveGameUiScreenButtons(screen: GameUiScreenV1, device: GameDisplaySize = screen.display): GameUiScreenButtonRegion[] {
  const { elements, placement } = resolveGameUiScreenLayout(screen, device)
  const visible = visibleGameDesignBounds(screen.display, device, placement)
  const buttons: GameUiScreenButtonRegion[] = []
  elements.forEach(({ element, bounds }, index) => {
    if (element.kind !== 'button' || !element.visible || !element.action
      || describeGameUiScreenButtonIssue(screen.id, screen.role, element)) return
    const left = Math.max(visible.x, bounds.x)
    const top = Math.max(visible.y, bounds.y)
    const right = Math.min(visible.x + visible.width, bounds.x + bounds.width)
    const bottom = Math.min(visible.y + visible.height, bounds.y + bounds.height)
    if (right <= left || bottom <= top) return
    const x = Math.max(0, left * placement.a + placement.e)
    const y = Math.max(0, top * placement.d + placement.f)
    const width = Math.min(device.width, right * placement.a + placement.e) - x
    const height = Math.min(device.height, bottom * placement.d + placement.f) - y
    if (width <= 0 || height <= 0) return
    buttons.push({ element: { ...element, action: element.action }, bounds: { x, y, width, height }, zIndex: index + 1 })
  })
  return buttons.sort((a, b) => a.element.tabOrder - b.element.tabOrder || a.zIndex - b.zIndex)
}
