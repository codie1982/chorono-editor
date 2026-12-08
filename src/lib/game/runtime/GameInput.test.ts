import { expect, it } from 'vitest'
import { DEFAULT_GAME_INPUT_MAP } from '../input/gameInputMap'
import type { GameInputTraceRow } from '../input/gameInputTrace'
import { GameInput } from './GameInput'

/** Capture owned trace values from one live Input Map and opt-in clock. */
function observe(input: GameInput) {
  const rows: GameInputTraceRow[] = []
  let now = 0
  input.setObserver(row => rows.push(row), () => ++now)
  return rows
}

it('admits ordered logical edges only at their consuming tick', () => {
  const input = new GameInput(true, { ...DEFAULT_GAME_INPUT_MAP,
    keyboard: { ...DEFAULT_GAME_INPUT_MAP.keyboard, interact: ['KeyF', 'KeyK'] } })
  const trace = observe(input)
  input.press('KeyF')
  input.press('KeyK')
  input.release('KeyF')
  input.touchInteract()
  input.release('KeyK')
  input.touchInteract()
  expect(trace).toEqual([])
  expect(input.sample(7).interactions).toBe(2)
  expect(trace.map(({ sequence, tick, action, device, control, phase, timestampMs }) =>
    [sequence, tick, action, device, control, phase, timestampMs])).toEqual([
    [1, 7, 'interact', 'keyboard', 'KeyF', 'press', 1],
    [2, 7, 'interact', 'keyboard', 'KeyK', 'release', 2],
    [3, 7, 'interact', 'touch', 'Action B', 'press', 3],
    [4, 7, 'interact', 'touch', 'Action B', 'release', 3],
  ])
  input.sample(8)
  expect(trace).toHaveLength(4)
  expect(input.activeDevice).toBe('touch')
})

it('consumes Pause at the current tick and clears committed holds without simulating another tick', () => {
  const input = new GameInput(true, DEFAULT_GAME_INPUT_MAP)
  const trace = observe(input)
  input.press('KeyD')
  input.press('Space')
  expect(input.sample(5)).toEqual({ x: 1, y: 0, interactions: 0, jump: true })
  input.press('KeyE')
  input.press('Escape')
  expect(input.takePause()).toBe(true)
  input.clear('Paused')
  expect(input.sample(6)).toEqual({ x: 0, y: 0, interactions: 0, jump: false })
  expect(trace.map(({ sequence, tick, action, phase, context, control }) => [sequence, tick, action, phase, context, control]))
    .toEqual([
      [1, 5, 'move', 'value', 'gameplay', 'KeyD'],
      [2, 5, 'jump', 'press', 'gameplay', 'Space'],
      [3, 5, 'pause', 'press', 'transport', 'Escape'],
      [4, 5, 'capture', 'clear', 'transport', 'Paused'],
      [5, 5, 'jump', 'release', 'transport', 'Space'],
      [6, 5, 'pause', 'release', 'transport', 'Escape'],
      [7, 5, 'move', 'value', 'transport', 'Paused'],
    ])
})

it('cancels a disconnected controller before its first consuming tick and leaves a keyboard edge intact', () => {
  const input = new GameInput(true, DEFAULT_GAME_INPUT_MAP)
  const trace = observe(input)
  input.setGamepad({ id: 'pad', x: 0, jump: false })
  input.setGamepad({ id: 'pad', x: 1, jump: true })
  input.press('KeyE')
  input.release('KeyE')
  input.setGamepad()
  expect(input.sample(1)).toEqual({ x: 0, y: 0, interactions: 1, jump: false })
  expect(trace.map(({ tick, action, device, phase }) => [tick, action, device, phase])).toEqual([
    [0, 'capture', 'gamepad', 'connected'], [0, 'capture', 'gamepad', 'disconnected'],
    [1, 'interact', 'keyboard', 'press'], [1, 'interact', 'keyboard', 'release'],
  ])

  input.setGamepad({ id: 'pad', x: 0, jump: false })
  input.setGamepad({ id: 'pad', x: -1, jump: true })
  input.sample(2)
  input.setGamepad()
  input.sample(3)
  expect(trace.slice(-3).map(({ tick, action, phase }) => [tick, action, phase])).toEqual([
    [2, 'capture', 'disconnected'], [3, 'jump', 'release'], [3, 'move', 'value'],
  ])
})

it('isolates failed diagnostics from physical actions', () => {
  const input = new GameInput(false, DEFAULT_GAME_INPUT_MAP)
  input.setObserver(() => { throw new Error('Observer failed') }, () => { throw new Error('Clock failed') })
  input.press('KeyE')
  input.release('KeyE')
  expect(input.sample(1).interactions).toBe(1)
  input.press('Escape')
  expect(input.takePause(1)).toBe(true)
  input.clear()
  input.setObserver(undefined)
  input.press('KeyE')
  expect(input.sample(2).interactions).toBe(1)
})

it('bounds a diagnostic burst while retaining the gameplay value at the consuming tick', () => {
  const input = new GameInput(false, DEFAULT_GAME_INPUT_MAP)
  const trace = observe(input)
  for (let index = 0; index < 1025; index++) input.setTouchMove(index % 2 === 0 ? 1 : 0, 0)
  expect(input.sample(1)).toEqual({ x: 1, y: 0, interactions: 0 })
  expect(trace).toHaveLength(1026)
  expect(trace[1024]).toMatchObject({ tick: 1, action: 'capture', control: '1 input trace observations omitted' })
  expect(trace[1025]).toMatchObject({ tick: 1, action: 'move', control: 'Final movement sample', x: 1, y: 0 })
})
