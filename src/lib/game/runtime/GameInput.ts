import { DEFAULT_GAME_INPUT_MAP, GAME_INPUT_ACTIONS, GAMEPAD_STANDARD_BUTTONS, isBindableGameInputCode,
  type GameInputAction, type GameInputMap } from '../input/gameInputMap'
import { GameInputTrace, type GameInputDevice, type GameInputTraceObserver } from '../input/gameInputTrace'

export const GAME_INPUT_INTERACTION_LIMIT = 256
const buttonActions = ['jump', 'interact', 'pause'] as const
type ButtonAction = typeof buttonActions[number]
type GamepadState = GamepadInputSample & { readonly centered: boolean }
interface ButtonEdges { jump: boolean; interactions: number; pause: boolean }

export interface GameInputSample {
  readonly x: number
  readonly y: number
  readonly interactions: number
  readonly jump?: boolean
}

/** Check a portable physical code. Existing recordings use the fixed legacy
 * profile. Configured recordings accept authorable codes and defer resolution to
 * their own Game's map. */
export function isGameInputCode(code: string, map?: GameInputMap): boolean {
  return map ? isBindableGameInputCode(code) : GAME_INPUT_ACTIONS.some(action => action !== 'pause'
    && DEFAULT_GAME_INPUT_MAP.keyboard[action]?.includes(code))
}

/** One standard controller report in normalized motion units after browser
 * calibration. `moveNeutral` disambiguates a centered stick and released buttons
 * from opposed physical directions with a combined zero vector. */
export interface GamepadInputSample {
  readonly id: string
  readonly x: number
  readonly y?: number
  readonly moveNeutral?: boolean
  readonly jump: boolean
  readonly interact?: boolean
  readonly pause?: boolean
}

/** Supply an empty per-source buffer for one-shot actions. */
function buttonEdges(): ButtonEdges { return { jump: false, interactions: 0, pause: false } }

/** Limit planar or horizontal motion to length one without changing direction. */
function normalizedMotion(x: number, y: number): Pick<GameInputSample, 'x' | 'y'> {
  const magnitude = Math.max(1, Math.hypot(x, y))
  return { x: x / magnitude, y: y / magnitude }
}

/** Session-owned device state. Holds reflect physical inputs and compatible
 * inputs share logical button edges. A short press remains queued through its
 * physical release until a tick or the host transport consumes it. The Game
 * supplies one validated immutable map for the session's entire lifetime. */
export class GameInput {
  private readonly keyActions = new Map<string, GameInputAction>()
  private readonly heldKeys = new Set<string>()
  private readonly heldPadActions = new Set<ButtonAction>()
  private touchX = 0
  private touchY = 0
  private localEdges = buttonEdges()
  private gamepadEdges = buttonEdges()
  private gamepad?: GamepadState
  private generation = 0
  private tick = 0
  private usedDevice?: GameInputDevice
  private trace?: GameInputTrace

  /** Resolve physical key lookups once. Omitting the map selects the historical
   * layout; its Escape belongs to the host rather than the Game. */
  constructor(readonly supportsJump = false, readonly map?: GameInputMap) {
    if (map?.devices.keyboard === false) return
    const keys = (map ?? DEFAULT_GAME_INPUT_MAP).keyboard
    for (const action of GAME_INPUT_ACTIONS) {
      if ((!map && action === 'pause') || (!supportsJump && action === 'jump')) continue
      if (map && supportsJump && (action === 'move-up' || action === 'move-down')) continue
      for (const code of keys[action] ?? []) this.keyActions.set(code, action)
    }
  }

  /** Revisions let the controller discard an already-consumed buffered press. */
  get clearGeneration(): number { return this.generation }

  /** The last meaningful physical device. Focus loss retains this preference. */
  get activeDevice(): GameInputDevice | undefined { return this.usedDevice }

  /** Attach opt-in input diagnostics. Replacing or clearing the observer drops
   * its queued rows and never changes accepted controls or source state. */
  setObserver(observer?: GameInputTraceObserver, now?: () => number): void {
    this.trace = observer ? new GameInputTrace(observer, now, this.movement) : undefined
  }

  /** Whether this session consumes a physical keyboard code. Space remains
   * available to the host's focused UI when mapped to an unavailable Jump. */
  acceptsKey(code: string): boolean { return this.keyActions.has(code) }

  /** Whether a paused transport may accept this physical key to resume. */
  acceptsPauseKey(code: string): boolean { return this.keyActions.get(code) === 'pause' }

  /** Return whether a physical key belongs to gameplay. Browser repeats do not
   * reconstruct held keys after focus, pause or world replacement. Alternate
   * bindings share a logical edge while an earlier control remains held. */
  press(code: string, repeat = false): boolean {
    const action = this.keyActions.get(code)
    if (!action) return false
    if (repeat || this.heldKeys.has(code)) return true
    this.usedDevice = 'keyboard'
    if (action === 'jump' || action === 'interact' || action === 'pause') {
      if (!this.map || !this.isHeld(action)) {
        this.queueButton(this.localEdges, action)
        this.trace?.button(action, 'press', 'keyboard', code, this.usedDevice)
      }
    }
    this.heldKeys.add(code)
    this.trace?.move(this.movement, 'keyboard', code, this.usedDevice)
    return true
  }

  /** Release a physical key while retaining pending action edges. */
  release(code: string): boolean {
    const action = this.keyActions.get(code)
    if (!action) return false
    if (this.heldKeys.delete(code)) {
      if ((action === 'jump' || action === 'interact' || action === 'pause') && !this.isHeld(action)) {
        this.trace?.button(action, 'release', 'keyboard', code, this.usedDevice)
      }
      this.trace?.move(this.movement, 'keyboard', code, this.usedDevice)
    }
    return true
  }

  /** Replace the enabled touch stick's held vector in normalized input space. */
  setTouchMove(x: number, y: number): void {
    if (this.map && (!this.map.devices.touch || !this.map.touch.stick)) return
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Game touch coordinates must be finite.')
    const oldX = this.touchX
    const oldY = this.touchY
    this.touchX = Math.max(-1, Math.min(1, x))
    this.touchY = Math.max(-1, Math.min(1, y))
    if ((this.touchX && this.touchX !== oldX) || (!this.supportsJump && this.touchY && this.touchY !== oldY)) this.usedDevice = 'touch'
    this.trace?.move(this.movement, 'touch', 'Touch direction control', this.usedDevice)
  }

  /** Inject one logical Interact action from session or test tooling. */
  pressInteract(): void {
    this.queueButton(this.localEdges, 'interact')
    this.trace?.pulse('interact', 'system', undefined, this.usedDevice)
  }

  /** Inject one logical Jump action when supported by level physics. */
  pressJump(): void {
    if (!this.supportsJump) return
    this.queueButton(this.localEdges, 'jump')
    this.trace?.pulse('jump', 'system', undefined, this.usedDevice)
  }

  /** Record one user activation on the touch Interact control. */
  touchInteract(): void { this.touchButton('interact') }

  /** Record one user activation on the touch Jump control. */
  touchJump(): void { this.touchButton('jump') }

  /** Record one user activation on the touch Pause control. */
  touchPause(): void { this.touchButton('pause') }

  /** Consume a transport request once, independently of simulation sampling. */
  takePause(lastTick = this.tick): boolean {
    const pause = this.localEdges.pause || this.gamepadEdges.pause
    this.localEdges.pause = false
    this.gamepadEdges.pause = false
    this.trace?.flush(lastTick, 'transport')
    return pause
  }

  /** Update or disconnect the observed controller. The first sample seeds
   * physical button state and motion re-arms only after a neutral report. A
   * disconnect or changed controller drops only that controller's pending work. */
  setGamepad(sample?: GamepadInputSample): void {
    if (this.map ? !this.map.devices.gamepad : !this.supportsJump) return
    const previous = this.gamepad
    if (sample && (!Number.isFinite(sample.x) || Math.abs(sample.x) > 1
      || !Number.isFinite(sample.y ?? 0) || Math.abs(sample.y ?? 0) > 1)) throw new RangeError('Gamepad motion must be normalized.')
    const neutral = sample?.moveNeutral ?? (sample?.x === 0 && (this.supportsJump || (sample.y ?? 0) === 0))
    if (!sample || !previous || previous.id !== sample.id) {
      this.replaceGamepad(previous, sample && { ...sample, centered: neutral })
      return
    }
    this.gamepad = { ...sample, centered: previous.centered || neutral }
    if (this.gamepad.centered && (sample.x && sample.x !== previous.x || sample.y && sample.y !== previous.y)) this.usedDevice = 'gamepad'
    for (const action of buttonActions) {
      if (!sample[action]) {
        if (this.heldPadActions.delete(action) && !this.isHeld(action)) {
          this.trace?.button(action, 'release', 'gamepad', this.padControl(action), this.usedDevice)
        }
      }
      else if (!previous[action]) {
        this.usedDevice = 'gamepad'
        if (!this.map || !this.isHeld(action)) {
          this.queueButton(this.gamepadEdges, action)
          this.trace?.button(action, 'press', 'gamepad', this.padControl(action), this.usedDevice)
        }
        this.heldPadActions.add(action)
      }
    }
    this.trace?.move(this.movement, 'gamepad', 'Gamepad directions', this.usedDevice)
  }

  /** Drop held inputs and buffered edges at a focus or lifecycle boundary. */
  clear(reason = 'Input released'): void {
    this.heldKeys.clear()
    this.heldPadActions.clear()
    this.touchX = 0
    this.touchY = 0
    this.localEdges = buttonEdges()
    this.gamepadEdges = buttonEdges()
    this.gamepad = undefined
    this.generation++
    this.trace?.clear(this.tick, reason, this.usedDevice)
  }

  /** Consume gameplay action edges on the next tick. Transport requests remain
   * for the host. Overflow stays visible until the input boundary is cleared. */
  sample(tick = this.tick + 1): GameInputSample {
    const interactions = this.localEdges.interactions + this.gamepadEdges.interactions
    if (interactions > GAME_INPUT_INTERACTION_LIMIT) throw new Error('Game input overflow. Clear input before continuing.')
    const movement = this.movement
    const jump = this.localEdges.jump || this.gamepadEdges.jump
    this.localEdges.interactions = this.gamepadEdges.interactions = 0
    this.localEdges.jump = this.gamepadEdges.jump = false
    this.tick = tick
    this.trace?.flush(tick, 'gameplay')
    return this.supportsJump ? { ...movement, interactions, jump } : { ...movement, interactions }
  }

  /** View motion without consuming an action. The authored map selects the
   * strongest unit-limited device vector. Input Map v1 stores device groups in
   * fixed order, so keyboard, gamepad, then touch win ties in that order.
   * Mapless projects retain their legacy movement combination. */
  get movement(): Pick<GameInputSample, 'x' | 'y'> {
    const keyboardX = Number(this.isKeyHeld('move-right')) - Number(this.isKeyHeld('move-left'))
    const pad = this.gamepad?.centered ? this.gamepad : undefined
    const keyboardY = this.supportsJump ? 0 : Number(this.isKeyHeld('move-down')) - Number(this.isKeyHeld('move-up'))
    if (!this.map) {
      if (this.supportsJump) return { x: keyboardX || this.touchX || pad?.x || 0, y: 0 }
      return normalizedMotion(keyboardX + this.touchX, keyboardY + this.touchY)
    }

    const padX = pad?.x ?? 0
    const padY = this.supportsJump ? 0 : pad?.y ?? 0
    const touchY = this.supportsJump ? 0 : this.touchY
    const keyboardMagnitude = Math.min(1, Math.hypot(keyboardX, keyboardY))
    const padMagnitude = Math.min(1, Math.hypot(padX, padY))
    const touchMagnitude = Math.min(1, Math.hypot(this.touchX, touchY))
    if (keyboardMagnitude >= padMagnitude && keyboardMagnitude >= touchMagnitude) return normalizedMotion(keyboardX, keyboardY)
    if (padMagnitude >= touchMagnitude) return normalizedMotion(padX, padY)
    return normalizedMotion(this.touchX, touchY)
  }

  /** An alternative key keeps its shared action held until the final release. */
  private isKeyHeld(action: GameInputAction): boolean {
    return (this.map ?? DEFAULT_GAME_INPUT_MAP).keyboard[action]?.some(code => this.heldKeys.has(code)) ?? false
  }

  /** Only newly captured controller edges count as held gameplay actions. */
  private isHeld(action: ButtonAction): boolean { return this.isKeyHeld(action) || this.heldPadActions.has(action) }

  /** Gate the on-screen pulse through the same map and logical held state. */
  private touchButton(action: ButtonAction): void {
    if (this.map && (!this.map.devices.touch || !this.map.touch[action] || this.isHeld(action))) return
    if (!this.map && action === 'pause' || action === 'jump' && !this.supportsJump) return
    this.usedDevice = 'touch'
    this.queueButton(this.localEdges, action)
    const control = action === 'jump' ? 'Action A' : action === 'interact' ? 'Action B' : 'Menu'
    this.trace?.pulse(action, 'touch', control, this.usedDevice)
  }

  /** Disconnect clears only the old controller's incoming work. A newly seen
   * controller seeds its pressed buttons and waits for neutral motion. */
  private replaceGamepad(previous?: GamepadState, next?: GamepadState): void {
    this.gamepadEdges = buttonEdges()
    this.gamepad = next
    if (previous && this.trace) {
      this.trace.cancelDevice('gamepad')
      for (const action of buttonActions) {
        if (this.heldPadActions.has(action) && !this.isKeyHeld(action)) {
          this.trace.button(action, 'release', 'gamepad', this.padControl(action), this.usedDevice)
        }
      }
      this.trace.connection(this.tick, 'disconnected', previous.id, this.usedDevice)
      this.trace.move(this.movement, 'gamepad', 'Gamepad directions', this.usedDevice)
    }
    this.heldPadActions.clear()
    if (next) this.trace?.connection(this.tick, 'connected', next.id, this.usedDevice)
  }

  /** Name the standard physical button shown in diagnostics. */
  private padControl(action: ButtonAction): string | undefined {
    const index = this.map ? this.map.gamepad.buttons[action] : action === 'jump' ? 0 : undefined
    return index !== undefined ? GAMEPAD_STANDARD_BUTTONS[index] : undefined
  }

  /** Saturate counters just above the reported limit to bound extra input work. */
  private queueButton(edges: ButtonEdges, action: ButtonAction): void {
    if (action === 'interact') edges.interactions = Math.min(GAME_INPUT_INTERACTION_LIMIT + 1, edges.interactions + 1)
    else if (action !== 'jump' || this.supportsJump) edges[action] = true
  }
}
