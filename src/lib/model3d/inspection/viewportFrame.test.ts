import { describe, expect, it } from 'vitest'
import { viewportFrameSize, viewportOverscanCamera } from './viewportFrame'

describe('3D viewport frame', () => {
  it('fits square and output aspects inside the available CSS box', () => {
    expect(viewportFrameSize(800, 400, 'fill', 16 / 9)).toEqual({ width: 800, height: 400 })
    expect(viewportFrameSize(800, 400, 'square', 16 / 9)).toEqual({ width: 400, height: 400 })
    expect(viewportFrameSize(300, 500, 'output', 16 / 9)).toEqual({ width: 300, height: 168.75 })
    expect(viewportFrameSize(800, 400, 'output', 16 / 9)).toEqual({ width: 400 * 16 / 9, height: 400 })
    expect(viewportFrameSize(800, 400, 'output', 9 / 16)).toEqual({ width: 225, height: 400 })
  })

  it('preserves the optical center and pixel scale when cropping a landscape overscan', () => {
    const camera = { projection: 'perspective' as const, yaw: 25, pitch: 30, distance: 6, targetX: 0, targetY: 0, targetZ: 0, fov: 60, orthoHeight: 4 }
    const height = 168.75, outerHeight = 500
    const expanded = viewportOverscanCamera(camera, height, outerHeight)
    expect(expanded.yaw).toBe(25)
    expect(expanded.distance).toBe(6)
    expect(Math.tan(expanded.fov * Math.PI / 360) / outerHeight).toBeCloseTo(Math.sqrt(3) / 3 / height)
    expect(expanded.orthoHeight / outerHeight).toBeCloseTo(4 / height)
  })
})
