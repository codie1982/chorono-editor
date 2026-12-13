import { describe, expect, it } from 'vitest'
import { DEFAULT_GAME_INPUT_MAP, GAME_INPUT_ACTIONS, assertGameInputMap, sameGameInputMap } from './gameInputMap'
import { evaluateGuard } from '../../statemachine/guard'
import { gameCamera2DWorldToDesign } from '../render/gameCamera2D'
import { gameDisplayTransform } from '../render/gameDisplayTransform'

for (const action of GAME_INPUT_ACTIONS) describe('portable ' + action + ' controls', () => {
  it('allows explicit keyboard unbinding', () => {
    const input = { ...DEFAULT_GAME_INPUT_MAP, keyboard: { ...DEFAULT_GAME_INPUT_MAP.keyboard, [action]: [] } }
    assertGameInputMap(input)
    expect(sameGameInputMap(input, DEFAULT_GAME_INPUT_MAP)).toBe(false)
    expect(sameGameInputMap(input, JSON.parse(JSON.stringify(input)))).toBe(true)
  })
  it('refuses duplicate keyboard alternatives', () => {
    expect(() => assertGameInputMap({ ...DEFAULT_GAME_INPUT_MAP, keyboard: { [action]: ['KeyV','KeyV'] } })).toThrow(/assigned/)
  })
  it('rejects excess alternatives', () => {
    expect(() => assertGameInputMap({ ...DEFAULT_GAME_INPUT_MAP, keyboard: { [action]: ['KeyQ','KeyW','KeyE','KeyR','KeyT'] } })).toThrow(/keyboard/)
  })
  it('rejects an unregistered gamepad button', () => {
    expect(() => assertGameInputMap({ ...DEFAULT_GAME_INPUT_MAP, gamepad: { ...DEFAULT_GAME_INPUT_MAP.gamepad, buttons: { [action]: 17 } } })).toThrow(/gamepad/i)
  })
})

const truth = {
  '>': [false,false,true,false,true], '>=': [false,true,true,false,true], '<': [true,false,false,false,false],
  '<=': [true,true,false,false,false], '==': [false,true,false,false,false], '!=': [true,false,true,false,true],
}
for (const op of Object.keys(truth) as (keyof typeof truth)[]) {
  for (const [i, level] of Array.from([-1, 0, 1, undefined, 0.001].entries())) it('State Machine ' + level + ' ' + op + ' 0', () => {
    const guard = { param: 'progress', op, value: 0 }
    expect(evaluateGuard(guard, name => name === 'progress' ? level : undefined)).toBe(truth[op][i])
  })
}

const display = { width: 640, height: 360 }
const level = { id: 'level', name: 'Level', width: 3000, height: 1600, entities: [], spawns: [], exits: [] }
const camera = { id: 'camera', name: 'View', x: 620, y: 380, viewHeight: 360 }
for (const mode of ['fit','fill','stretch','integer'] as const) {
  // Hand-computed fit, fill and integer magnifications include a sub-1 fallback and a one-pixel aspect mismatch.
  it.each([[640,360,1,1,1],[320,180,0.5,0.5,0.5],[1920,1080,3,3,3],[360,640,9/16,16/9,9/16],
    [720,720,9/8,2,1],[1280,360,1,2,1],[960,540,1.5,1.5,1],[853,479,479/360,853/640,1]])(
    mode + ' centers the active camera and round trips a pick at %i × %i', (width,height,fit,fill,integer) => {
      const device = gameDisplayTransform(display, {width,height}, mode)
      const world = gameCamera2DWorldToDesign(level, display, camera)
      const combined = device.multiply(world)
      const center = combined.applyToPoint(camera)
      expect(center.x).toBeCloseTo(width / 2, 9)
      expect(center.y).toBeCloseTo(height / 2, 9)
      const corner = combined.applyToPoint({ x: 940, y: 560 })
      const factor = { fit, fill, integer, stretch: 0 }[mode]
      expect(corner.x - center.x).toBeCloseTo(mode === 'stretch' ? width / 2 : 320 * factor, 9)
      expect(corner.y - center.y).toBeCloseTo(mode === 'stretch' ? height / 2 : 180 * factor, 9)
      const pick = combined.invert().applyToPoint(combined.applyToPoint({ x: 690, y: 300 }))
      expect(pick.x).toBeCloseTo(690, 9)
      expect(pick.y).toBeCloseTo(300, 9)
    })
}
