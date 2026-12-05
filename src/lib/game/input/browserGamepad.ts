import type { GameInput, GamepadInputSample } from '../runtime/GameInput'
import { DEFAULT_GAME_INPUT_MAP, type GameInputAction, type GameInputMap } from './gameInputMap'

type StandardGamepadSnapshot = Pick<Gamepad, 'id' | 'index' | 'connected' | 'mapping' | 'buttons' | 'axes'>
type GamepadReader = { getGamepads(): readonly (StandardGamepadSnapshot | null)[] }

/** Resolve the first connected standard pad for gameplay or focused UI.
 * A sandboxed or unavailable host reports a neutral device. */
export function readStandardGamepad(host?: GamepadReader): StandardGamepadSnapshot | undefined {
  try { return host?.getGamepads?.().find((item): item is StandardGamepadSnapshot => !!item?.connected && item.mapping === 'standard') }
  catch { return undefined }
}

/** The report used for this poll. Raw standard axes can be shown in Test Input
 * beside the calibrated action values without querying the device again. */
export interface GamepadPollResult {
  readonly id: string
  readonly index: number
  readonly axes: readonly number[]
  readonly sample: GamepadInputSample
}

export const SIDE_SCROLLER_INPUT_HELP = 'A/D or left/right arrows to move. Space to jump. E to interact. Gamepad: left stick or D-pad, south button to jump.'

/** Send the first connected standard gamepad's logical state to a session.
 * A paused host can request transport edges alone. Missing permission or
 * device removal cancels only controller state. Runtime owns edge consumption.
 * [Standard mapping](https://www.w3.org/TR/gamepad/#remapping)
 */
export function pollGamepad(input: GameInput, host?: GamepadReader, transportOnly = false): GamepadPollResult | undefined {
  const map = input.map
  if (map ? !map.devices.gamepad : !input.supportsJump || transportOnly) return
  const pad = readStandardGamepad(host)
  if (!pad) {
    input.setGamepad()
    return
  }
  const id = `${pad.index}:${pad.id}`
  const controls = map ? configuredGamepad(pad, map.gamepad, input.supportsJump, transportOnly) : legacyGamepad(pad)
  const sample = { id, ...controls }
  input.setGamepad(sample)
  return { id, index: pad.index, axes: pad.axes, sample }
}

/** Keep the pre-map Side Scroller response for existing project sources. */
function legacyGamepad(pad: StandardGamepadSnapshot): Omit<GamepadInputSample, 'id'> {
  const raw = pad.axes[0]
  const axis = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0
  const { deadZone } = DEFAULT_GAME_INPUT_MAP.gamepad
  const stick = Math.abs(axis) <= deadZone ? 0 : Math.sign(axis) * (Math.abs(axis) - deadZone) / (1 - deadZone)
  const left = !!pad.buttons[14]?.pressed, right = !!pad.buttons[15]?.pressed
  return { x: left || right ? Number(right) - Number(left) : stick, jump: !!pad.buttons[0]?.pressed }
}

/** Apply the radial dead zone in planar games and horizontal dead zone in
 * Side Scroller. Sensitivity scales the reopened range and clamps it at one. */
function configuredStick(pad: StandardGamepadSnapshot, settings: GameInputMap['gamepad'], horizontal: boolean): { x: number; y: number } {
  if (settings.stick === 'none') return { x: 0, y: 0 }
  const index = settings.stick === 'left' ? 0 : 2
  const x = normalizedAxis(pad.axes[index])
  const y = horizontal ? 0 : normalizedAxis(pad.axes[index + 1]) * (settings.invertY ? -1 : 1)
  const magnitude = Math.hypot(x, y)
  if (magnitude <= settings.deadZone) return { x: 0, y: 0 }
  const scale = Math.min(1, (magnitude - settings.deadZone) / (1 - settings.deadZone) * settings.sensitivity) / magnitude
  return { x: x * scale, y: y * scale }
}

/** An absent or invalid browser axis is neutral. */
function normalizedAxis(value?: number): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0
}

/** Read authored standard buttons. An assigned digital direction replaces
 * its corresponding analog axis until both ends of that axis are released. */
function configuredGamepad(pad: StandardGamepadSnapshot, settings: GameInputMap['gamepad'], horizontal: boolean,
  transportOnly: boolean): Omit<GamepadInputSample, 'id'> {
  const isPressed = (action: GameInputAction) => {
    const index = settings.buttons[action]
    return index !== undefined && Boolean(pad.buttons[index]?.pressed)
  }
  const pause = isPressed('pause')
  if (transportOnly) return { x: 0, y: 0, moveNeutral: true, jump: false, pause }
  const stick = configuredStick(pad, settings, horizontal)
  const left = isPressed('move-left'), right = isPressed('move-right')
  const up = !horizontal && isPressed('move-up'), down = !horizontal && isPressed('move-down')
  return {
    x: left || right ? Number(right) - Number(left) : stick.x,
    y: up || down ? Number(down) - Number(up) : stick.y,
    moveNeutral: !left && !right && !up && !down && stick.x === 0 && stick.y === 0,
    jump: horizontal && isPressed('jump'), interact: isPressed('interact'), pause,
  }
}
