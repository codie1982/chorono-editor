import { describe, expect, it } from 'vitest'
import { GameInput, isGameInputCode } from '../runtime/GameInput'
import { pollGamepad } from './browserGamepad'
import { DEFAULT_GAME_INPUT_MAP } from './gameInputMap'

describe('portable Jump action', () => {
  it('preserves planar movement and leaves Space available to a focused control', () => {
    const input = new GameInput()
    expect(isGameInputCode('Space')).toBe(true)
    expect(input.press('Space')).toBe(false)
    expect(input.release('Space')).toBe(false)
    input.pressJump()
    input.press('KeyD')
    input.press('KeyW')
    input.press('KeyE')
    input.release('KeyE')
    expect(input.sample()).toEqual({ x: 1 / Math.SQRT2, y: -1 / Math.SQRT2, interactions: 1 })
  })

  it('preserves a short press across nonconsuming reads and ignores held and repeated keys', () => {
    const input = new GameInput(true)
    input.press('Space')
    input.release('Space')
    input.press('KeyD')
    input.press('KeyW')
    expect(input.movement).toEqual({ x: 1, y: 0 })
    expect(input.sample()).toEqual({ x: 1, y: 0, interactions: 0, jump: true })
    expect(input.sample().jump).toBe(false)
    input.press('Space')
    expect(input.sample().jump).toBe(true)
    input.press('Space', true)
    expect(input.sample().jump).toBe(false)
    input.pressJump()
    const generation = input.clearGeneration
    input.clear()
    input.press('Space', true)
    input.press('KeyD', true)
    expect(input.clearGeneration).toBe(generation + 1)
    expect(input.sample()).toEqual({ x: 0, y: 0, interactions: 0, jump: false })
  })

  it('uses the same edge for a touch jump alongside horizontal touch movement', () => {
    const input = new GameInput(true)
    input.setTouchMove(-0.5, 1)
    input.pressJump()
    expect(input.sample()).toEqual({ x: -0.5, y: 0, interactions: 0, jump: true })
    expect(input.sample()).toEqual({ x: -0.5, y: 0, interactions: 0, jump: false })
  })
})

type StandardGamepadSnapshot = Pick<Gamepad, 'id' | 'index' | 'connected' | 'mapping' | 'buttons' | 'axes'>

/** Supply only the browser data the adapter observes. */
function controller({ axis = 0, axes = [axis, 0, 0, 0], pressed = [], mapping = 'standard', index = 0 }: {
  axis?: number; axes?: number[]; pressed?: readonly number[]; mapping?: GamepadMappingType; index?: number
} = {}): StandardGamepadSnapshot {
  return { id: 'Test', index, connected: true, mapping, axes,
    buttons: Array.from({ length: 17 }, (_, button) => ({
      touched: pressed.includes(button), pressed: pressed.includes(button), value: Number(pressed.includes(button)),
    })) }
}

it('uses the W3C standard mapping, preserves analog input and arms only fresh presses', () => {
  const input = new GameInput(true)
  const poll = (...pads: (StandardGamepadSnapshot | null)[]) => pollGamepad(input, { getGamepads: () => pads })
  poll(controller({ axis: 1, pressed: [0] }))
  expect(input.sample()).toEqual({ x: 0, y: 0, interactions: 0, jump: false })
  poll(controller({ axis: 0.1 }))
  expect(input.sample().x).toBe(0)
  poll(controller({ axis: -0.575, pressed: [0] }))
  expect(input.movement.x).toBeCloseTo(-0.5)
  expect(input.sample().jump).toBe(true)
  poll(controller({ axis: -0.575, pressed: [0, 15] }))
  expect(input.sample()).toEqual({ x: 1, y: 0, interactions: 0, jump: false })
  poll(controller({ axis: 1, pressed: [14, 15] }))
  expect(input.sample().x).toBe(0)
  input.press('KeyA')
  poll(controller({ axis: 0.575, pressed: [0] }))
  expect(input.sample()).toEqual({ x: -1, y: 0, interactions: 0, jump: true })
  poll(controller())
  poll(controller({ pressed: [0] }))
  poll(controller())
  expect(input.sample().jump).toBe(true)
  expect(input.sample().jump).toBe(false)
  input.clear()
  poll(controller({ axis: 1, pressed: [0] }))
  expect(input.sample()).toEqual({ x: 0, y: 0, interactions: 0, jump: false })
})

it('discards an unconsumed gamepad edge on disconnect and preserves other devices', () => {
  const input = new GameInput(true)
  const poll = (...pads: (StandardGamepadSnapshot | null)[]) => pollGamepad(input, { getGamepads: () => pads })
  poll(controller())
  poll(controller({ pressed: [0, 15] }))
  poll(null, controller({ mapping: '', index: 1 }))
  expect(input.sample()).toEqual({ x: 0, y: 0, interactions: 0, jump: false })
  poll(controller())
  poll(controller({ pressed: [0, 14] }))
  input.setTouchMove(1, 0)
  input.pressJump()
  pollGamepad(input, { getGamepads: () => { throw new Error('Permission denied') } })
  expect(input.sample()).toEqual({ x: 1, y: 0, interactions: 0, jump: true })
  expect(input.sample()).toEqual({ x: 1, y: 0, interactions: 0, jump: false })
})

it('shares an authored Interact edge across alternate keys and other devices until the final release', () => {
  const input = new GameInput(false, { ...DEFAULT_GAME_INPUT_MAP, keyboard: { interact: ['KeyF', 'KeyK'] } })
  expect(input.press('KeyE')).toBe(false)
  expect(input.press('KeyF')).toBe(true)
  pollGamepad(input, { getGamepads: () => [controller()] })
  expect(input.sample().interactions).toBe(1)
  input.press('KeyK')
  pollGamepad(input, { getGamepads: () => [controller({ pressed: [2] })] })
  input.release('KeyF')
  input.touchInteract()
  input.release('KeyK')
  input.touchInteract()
  expect(input.sample().interactions).toBe(0)
  pollGamepad(input, { getGamepads: () => [] })
  input.touchInteract()
  expect(input.sample().interactions).toBe(1)
  input.press('KeyF')
  input.release('KeyF')
  expect(input.sample().interactions).toBe(1)
})

it('gates touch controls and keeps Pause out of gameplay sampling', () => {
  const input = new GameInput(true, {
    ...DEFAULT_GAME_INPUT_MAP,
    devices: { keyboard: false, gamepad: false, touch: true },
    touch: { stick: false, jump: false, interact: false, pause: true },
  })
  expect(input.acceptsKey('KeyE')).toBe(false)
  expect(input.acceptsPauseKey('Escape')).toBe(false)
  input.setTouchMove(1, 0)
  input.touchInteract()
  input.touchJump()
  input.touchPause()
  pollGamepad(input, { getGamepads: () => [controller({ pressed: [0, 2, 9] })] })
  expect(input.sample()).toEqual({ x: 0, y: 0, interactions: 0, jump: false })
  expect(input.takePause()).toBe(true)
  expect(input.takePause()).toBe(false)
})

it('consumes only controls supported by an authored Level profile', () => {
  const sideScroller = new GameInput(true, DEFAULT_GAME_INPUT_MAP)
  const planar = new GameInput(false, DEFAULT_GAME_INPUT_MAP)
  expect(sideScroller.press('KeyW')).toBe(false)
  expect(sideScroller.press('Space')).toBe(true)
  expect(planar.press('KeyW')).toBe(true)
  expect(planar.press('Space')).toBe(false)
  expect(planar.acceptsPauseKey('Escape')).toBe(true)
  expect(new GameInput(true).press('KeyW')).toBe(true)
})

it('selects the strongest unit-limited Move vector and resolves device ties in stable order', () => {
  const input = new GameInput(false, DEFAULT_GAME_INPUT_MAP)
  input.setGamepad({ id: 'pad', x: 0, y: 0, jump: false })
  input.setGamepad({ id: 'pad', x: -0.2, y: 0, jump: false })
  input.press('KeyD')
  input.press('KeyW')
  input.press('ArrowUp')
  input.release('KeyW')
  expect(input.movement).toEqual({ x: 1 / Math.SQRT2, y: -1 / Math.SQRT2 })
  input.release('ArrowUp')
  expect(input.movement).toEqual({ x: 1, y: 0 })
  input.setGamepad({ id: 'pad', x: -1, y: 0, jump: false })
  input.setTouchMove(0, 1)
  expect(input.movement).toEqual({ x: 1, y: 0 })
  input.release('KeyD')
  expect(input.movement).toEqual({ x: -1, y: 0 })
  input.setGamepad({ id: 'pad', x: -0.2, y: 0, jump: false })
  expect(input.movement).toEqual({ x: 0, y: 1 })
  const legacy = new GameInput()
  legacy.press('KeyD')
  legacy.setTouchMove(-0.2, 0)
  expect(legacy.movement).toEqual({ x: 0.8, y: 0 })
})

it('calibrates an authored right stick and supports independently remapped planar buttons', () => {
  const input = new GameInput(false, {
    ...DEFAULT_GAME_INPUT_MAP,
    gamepad: { stick: 'right', deadZone: 0.2, sensitivity: 2, invertY: true,
      buttons: { 'move-right': 11, interact: 3, pause: 8 } },
  })
  const poll = (pad: StandardGamepadSnapshot, transportOnly = false) => pollGamepad(input, { getGamepads: () => [pad] }, transportOnly)
  poll(controller({ axes: [0, 0, 0, 0.4], pressed: [3, 8] }))
  expect(input.sample()).toEqual({ x: 0, y: 0, interactions: 0 })
  expect(input.takePause()).toBe(false)
  poll(controller({ axes: [1, -1, 0, 0.1] }))
  expect(input.movement).toEqual({ x: 0, y: 0 })
  poll(controller({ axes: [1, -1, 0, 0.4], pressed: [3] }))
  const frame = input.sample()
  expect(frame.x).toBe(0)
  expect(frame.y).toBeCloseTo(-0.5)
  expect(frame.interactions).toBe(1)
  poll(controller({ pressed: [11, 8] }))
  expect(input.movement).toEqual({ x: 1, y: 0 })
  expect(input.takePause()).toBe(true)
  input.clear()
  poll(controller({ pressed: [3, 11] }), true)
  poll(controller({ axes: [0, 0, 1, 1], pressed: [3, 8, 11] }), true)
  expect(input.sample()).toEqual({ x: 0, y: 0, interactions: 0 })
  expect(input.takePause()).toBe(true)
})

it('does not rearm opposed controller directions until they are both released', () => {
  const input = new GameInput(false, DEFAULT_GAME_INPUT_MAP)
  const poll = (pressed: readonly number[] = []) => pollGamepad(input, { getGamepads: () => [controller({ pressed })] })
  poll([14, 15])
  poll([15])
  expect(input.movement.x).toBe(0)
  poll()
  poll([15])
  expect(input.movement.x).toBe(1)
})

it('exposes the same raw report and calibrated observation to Test Input, ignoring neutral noise for activity', () => {
  const input = new GameInput(false, DEFAULT_GAME_INPUT_MAP)
  const poll = (pad: StandardGamepadSnapshot) => pollGamepad(input, { getGamepads: () => [pad] })
  expect(poll(controller({ axis: 0.1 }))).toMatchObject({ id: '0:Test', axes: [0.1, 0, 0, 0],
    sample: { x: 0, y: 0, moveNeutral: true, jump: false } })
  expect(input.activeDevice).toBeUndefined()
  const moving = controller({ axis: 0.575 })
  expect(poll(moving)?.sample.x).toBeCloseTo(0.5)
  expect(input.activeDevice).toBe('gamepad')
  input.press('KeyW')
  expect(input.activeDevice).toBe('keyboard')
  poll(moving)
  expect(input.activeDevice).toBe('keyboard')
  input.clear()
  poll(moving)
  expect(input.movement.x).toBe(0)
  expect(input.activeDevice).toBe('keyboard')
})
