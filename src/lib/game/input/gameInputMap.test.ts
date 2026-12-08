import { describe, expect, it } from 'vitest'
import { assertGameInputMap, DEFAULT_GAME_INPUT_MAP, isBindableGameInputCode, sameGameInputMap } from './gameInputMap'

describe('portable Game Input Map', () => {
  it('roundtrips ordered alternatives and accepts physical keyboard codes', () => {
    const restored: unknown = JSON.parse(JSON.stringify(DEFAULT_GAME_INPUT_MAP))
    assertGameInputMap(restored)
    expect(sameGameInputMap(restored, DEFAULT_GAME_INPUT_MAP)).toBe(true)
    expect(isBindableGameInputCode('KeyF')).toBe(true)
    expect(isBindableGameInputCode('Numpad1')).toBe(true)
    expect(isBindableGameInputCode('Escape')).toBe(true)
    expect(isBindableGameInputCode('f')).toBe(false)
    expect(isBindableGameInputCode('KeyF\n')).toBe(false)
    expect(isBindableGameInputCode('Tab')).toBe(false)
    expect(isBindableGameInputCode('MetaLeft')).toBe(false)
    expect(isBindableGameInputCode('Unidentified')).toBe(false)
    const remapped = { ...restored, keyboard: { ...restored.keyboard, 'move-left': ['ArrowLeft', 'KeyA'] } } as const
    expect(sameGameInputMap(remapped, restored)).toBe(false)
  })

  it('rejects duplicate controls and invalid calibration at the source boundary', () => {
    expect(() => assertGameInputMap({ ...DEFAULT_GAME_INPUT_MAP, keyboard: { interact: ['KeyA'], jump: ['KeyA'] } }))
      .toThrow('Game keyboard binding KeyA is already assigned.')
    expect(() => assertGameInputMap({ ...DEFAULT_GAME_INPUT_MAP, gamepad: { ...DEFAULT_GAME_INPUT_MAP.gamepad, buttons: { jump: 0, interact: 0 } } }))
      .toThrow('Gamepad button Button South is already assigned.')
    expect(() => assertGameInputMap({ ...DEFAULT_GAME_INPUT_MAP, gamepad: { ...DEFAULT_GAME_INPUT_MAP.gamepad, deadZone: 1 } }))
      .toThrow('Gamepad Dead Zone')
    expect(() => assertGameInputMap({ ...DEFAULT_GAME_INPUT_MAP, gamepad: { ...DEFAULT_GAME_INPUT_MAP.gamepad, sensitivity: Infinity } }))
      .toThrow('Gamepad Sensitivity')
  })
})
