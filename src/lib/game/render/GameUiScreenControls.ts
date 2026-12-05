import { readStandardGamepad } from '../input/browserGamepad'
import type { GameUiScreenAction, GameUiScreenV1 } from '../ui-screen'
import { gameUiScreenButtonLabel, resolveGameUiScreenButtons } from '../ui-screen'
import type { GameDisplaySize } from './gameDisplayTransform'

type Activation = (action: GameUiScreenAction) => void

/** Place accessible actions over the same device geometry used by the
 * canvas painter. The host owns all game state changes. This instance owns
 * DOM listeners, focus restoration and the Pause-menu controller poll. */
export class GameUiScreenControls {
  private readonly owner: Document
  private readonly lifetime = new AbortController()
  private readonly buttons = new Map<string, HTMLButtonElement>()
  private screen?: GameUiScreenV1
  private opener?: HTMLElement
  private openerId?: string
  private padId = ''
  private padReady = false
  private direction = 0
  private acceptHeld = false
  private request?: number
  private gamepadAllowed = false

  constructor(private readonly host: HTMLElement, private readonly fallback: () => HTMLElement | null,
    private readonly activate: Activation) {
    this.owner = host.ownerDocument
    host.tabIndex = -1
    host.addEventListener('keydown', this.onKeyDown, { signal: this.lifetime.signal })
    host.addEventListener('click', this.onClick, { signal: this.lifetime.signal })
    host.addEventListener('focusout', event => {
      if (!host.contains(event.relatedTarget as Node | null)) this.resetPad()
    }, { signal: this.lifetime.signal })
    this.owner.defaultView?.addEventListener('blur', () => this.resetPad(), { signal: this.lifetime.signal })
    this.owner.addEventListener('visibilitychange', () => this.resetPad(), { signal: this.lifetime.signal })
  }

  /** Reconcile live extents without remounting focused buttons on each frame.
   * `device` is the renderer's logical input to the display transform, while
   * `size` is this host's CSS pixel extent after the editor fits a preview.
   * Return whether the device can show at least one authored control. */
  update(screen: GameUiScreenV1 | undefined, device: GameDisplaySize, size: GameDisplaySize, gamepadAllowed: boolean): boolean {
    const entering = screen?.role === 'pause' && this.screen?.role !== 'pause'
    const leaving = screen?.role !== 'pause' && this.screen?.role === 'pause'
    const hadFocus = this.host.contains(this.owner.activeElement)
    if (entering) {
      const focused = this.owner.activeElement as HTMLElement | null
      this.opener = focused && focused !== this.owner.body && focused !== this.owner.documentElement ? focused : undefined
      this.openerId = this.buttons.get(focused?.dataset.gameUiButton ?? '') === focused ? focused?.dataset.gameUiButton : undefined
    }
    if (screen !== this.screen) {
      this.host.replaceChildren()
      this.buttons.clear()
      this.screen = screen
      if (screen) {
        this.host.setAttribute('role', screen.role === 'pause' ? 'dialog' : 'group')
        this.host.setAttribute('aria-label', screen.name)
      } else {
        this.host.removeAttribute('role')
        this.host.removeAttribute('aria-label')
      }
    }
    this.host.dataset.gameUiControls = screen?.role ?? ''
    const resolved = screen && size.width > 0 && size.height > 0 ? resolveGameUiScreenButtons(screen, device) : []
    const sx = size.width / device.width, sy = size.height / device.height
    this.buttons.forEach((button, id) => {
      if (resolved.some(item => item.element.id === id)) return
      button.remove()
      this.buttons.delete(id)
    })
    resolved.forEach(({ element, bounds, zIndex }, index) => {
      let button = this.buttons.get(element.id)
      if (!button) {
        button = this.owner.createElement('button')
        button.type = 'button'
        button.dataset.gameUiButton = element.id
        button.dataset.gameUiAction = element.action
        button.setAttribute('aria-label', gameUiScreenButtonLabel(element))
        this.buttons.set(element.id, button)
        this.host.insertBefore(button, this.host.children[index] ?? null)
      }
      Object.assign(button.style, { left: `${bounds.x * sx}px`, top: `${bounds.y * sy}px`,
        width: `${bounds.width * sx}px`, height: `${bounds.height * sy}px`, zIndex: String(zIndex) })
    })
    if (entering) {
      this.focusFirst()
      this.resetPad()
    } else if (leaving) {
      this.cancelPoll()
      if (hadFocus) this.restoreFocus()
      this.opener = undefined
      this.openerId = undefined
    } else if (screen?.role === 'pause' && hadFocus && !this.host.contains(this.owner.activeElement)) this.focusFirst()
    if (this.gamepadAllowed !== gamepadAllowed) this.resetPad()
    this.gamepadAllowed = gamepadAllowed
    this.schedulePoll()
    return resolved.length > 0
  }

  /** Release native listeners and any menu frame callback without moving focus
   * out of a host that is closing or returning to its editor transport. */
  dispose(): void {
    this.cancelPoll()
    this.lifetime.abort()
    this.host.replaceChildren()
    this.buttons.clear()
  }

  private focusFirst(): void {
    const first = this.host.querySelector('button') ?? this.host
    first.focus({ preventScroll: true })
  }

  private restoreFocus(): void {
    const opener = this.openerId && this.buttons.get(this.openerId) || this.opener
    if (opener?.isConnected) opener.focus({ preventScroll: true })
    if (!opener?.isConnected || this.owner.activeElement !== opener) this.fallback()?.focus({ preventScroll: true })
  }

  private moveFocus(direction: number): void {
    const controls = Array.from(this.host.querySelectorAll('button'))
    if (!controls.length) return
    const selected = controls.indexOf(this.owner.activeElement as HTMLButtonElement)
    const index = selected === -1 ? 0 : (selected + direction + controls.length) % controls.length
    controls[index].focus({ preventScroll: true })
  }

  private onClick = (event: MouseEvent): void => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-game-ui-action]')
    if (!button || !this.host.contains(button)) return
    const action = button.dataset.gameUiAction
    if (action === 'pause' || action === 'resume') {
      event.stopPropagation()
      this.activate(action)
    }
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
    if (this.screen?.role !== 'pause') return
    event.stopPropagation()
    const direction = event.key === 'Tab' ? (event.shiftKey ? -1 : 1)
      : ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 0
    if (direction && this.buttons.size > 0) {
      event.preventDefault()
      if (!event.repeat) this.moveFocus(direction)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (!event.repeat) this.activate('resume')
    }
  }

  /** Wait for released navigation/confirm after arrival, device change or
   * focus loss so one physical press cannot act in two input contexts. */
  private resetPad(): void {
    this.padId = ''
    this.padReady = false
    this.direction = 0
    this.acceptHeld = false
  }

  private schedulePoll(): void {
    if (this.screen?.role !== 'pause' || !this.gamepadAllowed) { this.cancelPoll(); return }
    if (this.request === undefined) this.request = this.owner.defaultView?.requestAnimationFrame(this.poll)
  }

  private cancelPoll(): void {
    if (this.request !== undefined) this.owner.defaultView?.cancelAnimationFrame(this.request)
    this.request = undefined
  }

  private poll = (): void => {
    this.request = undefined
    this.schedulePoll()
    const pad = !this.owner.hidden && this.owner.hasFocus() && this.host.contains(this.owner.activeElement)
      ? readStandardGamepad(this.owner.defaultView?.navigator) : undefined
    if (!pad) { this.resetPad(); return }
    const id = `${pad.index}:${pad.id}`
    if (this.padId !== id) { this.resetPad(); this.padId = id }
    const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0
    const stick = Math.abs(x) > Math.abs(y) ? x : y
    const direction = pad.buttons[13]?.pressed || pad.buttons[15]?.pressed ? 1
      : pad.buttons[12]?.pressed || pad.buttons[14]?.pressed ? -1 : Math.abs(stick) > .5 ? Math.sign(stick) : 0
    const accept = !!pad.buttons[0]?.pressed
    if (!direction && !accept) this.padReady = true
    if (this.padReady && direction && this.direction === 0) this.moveFocus(direction)
    if (this.padReady && accept && !this.acceptHeld && this.owner.activeElement?.matches('button')) {
      (this.owner.activeElement as HTMLButtonElement).click()
    }
    this.direction = direction
    this.acceptHeld = accept
  }
}
