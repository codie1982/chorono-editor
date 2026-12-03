import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GAME_EDITOR_CAMERA, gameFrameToWorld, resolveGameViewportGeometry, zoomGameEditorCamera,
} from './gameViewportGeometry'

const design = { width: 1920, height: 1080, scaling: 'fit' } as const
const world = { width: 960, height: 540 }
const portrait = { width: 1080, height: 1920 }
const panel = { width: 540, height: 960 }

describe('Game viewport geometry', () => {
  it('fits the game into a portrait frame and rejects drops in its letterbox', () => {
    const geometry = resolveGameViewportGeometry(panel, world, design, portrait, '2d', DEFAULT_GAME_EDITOR_CAMERA)!
    expect(geometry.frame).toEqual(panel)
    expect(geometry.designToFrame.toArray()).toEqual([0.28125, 0, 0, 0.28125, 0, 328.125])
    expect(gameFrameToWorld(geometry, { x: 54, y: 358.5 })).toEqual({ x: 96, y: 54 })
    expect(gameFrameToWorld(geometry, { x: 270, y: 320 })).toBeUndefined()
  })

  it('maps the cropped viewport edge with Fill and each axis with Stretch', () => {
    const fill = resolveGameViewportGeometry(panel, world, { ...design, scaling: 'fill' }, portrait, '2d', DEFAULT_GAME_EDITOR_CAMERA)!
    expect(gameFrameToWorld(fill, { x: 0, y: 0 })?.x).toBeCloseTo(328.125)
    expect(gameFrameToWorld(fill, { x: 540, y: 960 })?.x).toBeCloseTo(631.875)
    const stretch = resolveGameViewportGeometry(panel, world, { ...design, scaling: 'stretch' }, portrait, '2d', DEFAULT_GAME_EDITOR_CAMERA)!
    expect(gameFrameToWorld(stretch, { x: 54, y: 96 })).toEqual({ x: 96, y: 54 })
  })

  it('rounds the Integer multiplier in device pixels and falls back to Fit below 1×', () => {
    const integer = resolveGameViewportGeometry({ width: 400, height: 300 }, world,
      { width: 320, height: 180, scaling: 'integer' }, { width: 800, height: 600 }, '2d', DEFAULT_GAME_EDITOR_CAMERA)!
    expect(integer.designToFrame.toArray()).toEqual([1, 0, 0, 1, 40, 60])
    const subpixel = resolveGameViewportGeometry(panel, world, { ...design, scaling: 'integer' }, portrait, '2d', DEFAULT_GAME_EDITOR_CAMERA)!
    expect(subpixel.designToFrame.toArray()).toEqual([0.28125, 0, 0, 0.28125, 0, 328.125])
  })

  it('inverts the 2.5D plane and keeps the same world position under the zoom point', () => {
    const size = { width: 200, height: 200 }
    const bounds = { width: 100, height: 60 }
    const cursor = { x: 81.25, y: 71.875 }
    const display = { ...size, scaling: 'fit' } as const
    const geometry = resolveGameViewportGeometry(size, bounds, display, size, '2.5d', DEFAULT_GAME_EDITOR_CAMERA)!
    expect(gameFrameToWorld(geometry, cursor)).toEqual({ x: 20, y: 15 })
    expect(gameFrameToWorld(geometry, { x: 0, y: 20 })).toBeUndefined()
    const camera = zoomGameEditorCamera(DEFAULT_GAME_EDITOR_CAMERA, 2, { x: -18.75, y: -28.125 })
    const zoomed = resolveGameViewportGeometry(size, bounds, display, size, '2.5d', camera)!
    expect(gameFrameToWorld(zoomed, cursor)).toEqual({ x: 20, y: 15 })
  })
})
