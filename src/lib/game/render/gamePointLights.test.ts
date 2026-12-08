import { expect, it, vi } from 'vitest'
import type { GameActorFrame } from '../runtime/prepareLevel'
import { gameActorFallbackAppearance } from './gameActorFallbackAppearance'
import { drawGamePointLights, sampleGamePointLights } from './gamePointLights'

const light = { radius: 80, color: '#ffffff', intensity: .8 }
const actor: GameActorFrame = {
  id: 'lamp', name: 'Lamp', x: 160, y: 120, rotation: 90, scaleX: 2, scaleY: -3, isPlayer: false, light2d: light,
}

it('interpolates the light center by Actor identity and preserves its world radius', () => {
  const next = { ...actor, id: 'next', x: 240, y: 60 }
  expect(sampleGamePointLights([actor, next], [{ ...actor, x: 120, y: 80 }, actor], .25)).toEqual([
    { id: 'lamp', x: 130, y: 90, ...light }, { id: 'next', x: 240, y: 60, ...light },
  ])
  expect(sampleGamePointLights([{ ...actor, hidden: true }, { ...next, light2d: { ...light, intensity: 0 } }], undefined, 1))
    .toEqual([])
  expect(gameActorFallbackAppearance(actor)).toBeUndefined()
  expect(gameActorFallbackAppearance({ ...actor, collider: { width: 30, height: 20 } })).toMatchObject({ width: 30, height: 20 })
})

it('screens independently faded radial fields in source order without touching the no-light path', () => {
  const addColorStop = vi.fn()
  const ctx = { globalAlpha: .5, globalCompositeOperation: 'source-over', fillStyle: '#000000',
    createRadialGradient: vi.fn(() => ({ addColorStop })), save: vi.fn(), restore: vi.fn(), fillRect: vi.fn() }
  const canvas = ctx as unknown as CanvasRenderingContext2D
  drawGamePointLights(canvas, [])
  expect(ctx.save).not.toHaveBeenCalled()
  const states: Array<[string, number]> = []
  ctx.fillRect.mockImplementation(() => { states.push([ctx.globalCompositeOperation, ctx.globalAlpha]) })
  drawGamePointLights(canvas, [
    { id: 'lamp', x: 130, y: 90, ...light },
    { id: 'next', x: 240, y: 60, radius: 40, color: '#f08020', intensity: .25 },
  ])
  expect(ctx.createRadialGradient.mock.calls).toEqual([[130, 90, 0, 130, 90, 80], [240, 60, 0, 240, 60, 40]])
  expect(addColorStop.mock.calls).toEqual([[0, '#ffffff'], [1, '#ffffff00'], [0, '#f08020'], [1, '#f0802000']])
  expect(ctx.fillRect.mock.calls).toEqual([[50, 10, 160, 160], [200, 20, 80, 80]])
  expect(states).toEqual([['screen', .4], ['screen', .125]])
  expect(ctx.restore).toHaveBeenCalledExactlyOnceWith()
})
