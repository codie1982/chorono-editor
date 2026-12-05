import { expect, it } from 'vitest'
import { DEFAULT_GAME_INPUT_MAP as defaults, type GameInputMap } from './gameInputMap'
import { allowsGameInputDevice, gameInputHelp, gameTouchControls } from './inputPresentation'

it('does not advertise disabled devices, old keys, or unavailable Jump in an authored Top Down Game', () => {
  const map: GameInputMap = {
    ...defaults,
    devices: { keyboard: true, gamepad: false, touch: false },
    keyboard: { interact: ['KeyF'], jump: ['KeyV'], pause: ['KeyP'] },
  }
  expect(gameTouchControls(map, false)).toEqual({ movement: false, jump: false, interact: false, pause: false })
  expect(gameInputHelp(map, false)).toBe('Keyboard · Interact F · Pause / Resume P')
  expect(gameInputHelp(map, true)).toBe('Keyboard · Jump V · Interact F · Pause / Resume P')
})

it('keeps legacy touch behavior and displays authored Stick and button names for the active Level', () => {
  expect(gameTouchControls(undefined, true)).toEqual({ movement: true, jump: true, interact: true, pause: false })
  const map: GameInputMap = {
    ...defaults,
    devices: { keyboard: false, gamepad: true, touch: true },
    gamepad: { ...defaults.gamepad, stick: 'right', buttons: { interact: 3, pause: 9 } },
    touch: { stick: false, jump: true, interact: false, pause: true },
  }
  expect(gameTouchControls(map, false)).toEqual({ movement: false, jump: false, interact: false, pause: true })
  expect(gameInputHelp(map, false)).toContain('Move Right stick · Interact Button North · Pause / Resume Start')
})

it('restricts a single-device preview while leaving the authored map intact', () => {
  const sources = ['keyboard', 'gamepad', 'touch'] as const
  expect(sources.filter(source => allowsGameInputDevice('keyboard', source, defaults, false))).toEqual(['keyboard'])
  expect(sources.filter(source => allowsGameInputDevice('auto', source, defaults, false))).toEqual(sources)
  expect(gameInputHelp(defaults, false, 'touch')).toBe('Touch · use the on-screen controls')
  expect(gameInputHelp(defaults, false, 'gamepad')).not.toMatch(/Keyboard|Touch/)
  const noGamepad = { ...defaults, devices: { ...defaults.devices, gamepad: false } }
  expect(allowsGameInputDevice('gamepad', 'gamepad', noGamepad, false)).toBe(false)
  expect(allowsGameInputDevice('gamepad', 'gamepad', undefined, false)).toBe(false)
  expect(allowsGameInputDevice('gamepad', 'gamepad', undefined, true)).toBe(true)
})
