import { expect, it } from 'vitest'
import { sampleGameCamera2D } from './sampleGameCamera2D'

it('samples camera coordinates without modifying either committed frame or changing the authored span', () => {
  const previousCamera2d = Object.freeze({ id: 'camera', name: 'Camera', x: 640, y: 200, viewHeight: 360 })
  const camera2d = Object.freeze({ ...previousCamera2d, x: 820, y: 240 })
  expect(sampleGameCamera2D({ camera2d, previousCamera2d, alpha: 0.25 })).toEqual({ ...camera2d, x: 685, y: 210 })
  expect(sampleGameCamera2D({ camera2d, previousCamera2d, alpha: 1 })).toBe(camera2d)
  expect(sampleGameCamera2D({ camera2d, previousCamera2d: { ...previousCamera2d, id: 'old' }, alpha: 0.25 })).toBe(camera2d)
  expect(sampleGameCamera2D({ camera2d: undefined, previousCamera2d, alpha: 0.25 })).toBeUndefined()
})
