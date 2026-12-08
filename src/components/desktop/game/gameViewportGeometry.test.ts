import { describe, expect, it } from 'vitest'
import { gameCamera2DWorldCorners, gameCamera2DWorldRect, gameCamera2DWorldToDesign } from '@/lib/game/render/gameCamera2D'
import { sampleGameCamera2D } from '@/lib/game/render/sampleGameCamera2D'
import type { GameCamera2D } from '@/lib/game/types'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import {
  DEFAULT_GAME_EDITOR_CAMERA, frameGameCamera, gameFrameToWorld, resolveGameCameraFollowGuides, resolveGameSceneGeometry,
  resolveGameViewportGeometry, zoomGameEditorCamera,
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

  it('keeps the world outside Camera2D pickable in Scene while Preview crops it', () => {
    const display = { ...portrait, scaling: 'fit' } as const
    const camera2d = { id: 'camera', name: 'Game Camera', x: 640, y: 260, viewHeight: 300 }
    const outside = { x: 160, y: 270 }
    const scene = resolveGameSceneGeometry(panel, world, '2d', DEFAULT_GAME_EDITOR_CAMERA)!
    const editPoint = scene.designToFrame.applyToPoint(scene.worldToDesign.applyToPoint(outside))
    expect(gameFrameToWorld(scene, editPoint)).toEqual(outside)
    const preview = resolveGameViewportGeometry(panel, world, display, portrait, '2d', DEFAULT_GAME_EDITOR_CAMERA, camera2d)!
    const cropped = preview.designToFrame.applyToPoint(preview.worldToDesign.applyToPoint(outside))
    expect(cropped.x).toBeLessThan(0)
    expect(gameFrameToWorld(preview, cropped)).toBeUndefined()
    const center = { x: camera2d.x, y: camera2d.y }
    const visible = preview.designToFrame.applyToPoint(preview.worldToDesign.applyToPoint(center))
    expect(gameFrameToWorld(preview, visible)).toEqual(center)
  })

  it('frames the authored camera in Scene without moving its world center or changing its range', () => {
    const dock = { width: 800, height: 600 }
    const camera2d = { id: 'camera', name: 'Game Camera', x: 640, y: 260, viewHeight: 300 }
    const coverage = gameCamera2DWorldRect(world, portrait, camera2d)
    const scene = resolveGameSceneGeometry(dock, world, '2d', DEFAULT_GAME_EDITOR_CAMERA)!
    const navigation = frameGameCamera(scene, coverage)
    const framed = resolveGameSceneGeometry(dock, world, '2d', navigation)!
    const center = framed.worldToDesign.applyToPoint(camera2d)
    expect(center.x).toBeCloseTo(400)
    expect(center.y).toBeCloseTo(300)
    expect(framed.worldToDesign.d * coverage.height).toBeCloseTo(480)
    expect(gameCamera2DWorldRect(world, portrait, camera2d)).toEqual(coverage)
  })

  it('uses the same interpolated camera transform for DOM and Canvas, independent of device bars', () => {
    const sampled = sampleGameCamera2D({
      camera2d: { id: 'camera', name: 'Camera', x: 820, y: 260, viewHeight: 360 },
      previousCamera2d: { id: 'camera', name: 'Camera', x: 640, y: 260, viewHeight: 360 },
      alpha: 0.5,
    })
    const display = { ...design }
    const sameCameraNarrowDevice = resolveGameViewportGeometry(panel, world, display, portrait, '2d',
      DEFAULT_GAME_EDITOR_CAMERA, sampled)!
    expect(sameCameraNarrowDevice.worldToDesign.toArray()).toEqual([3, 0, 0, 3, -1230, -240])
    expect(sameCameraNarrowDevice.worldToDesign.toArray()).toEqual(gameCamera2DWorldToDesign(world, display, sampled).toArray())
    expect(sameCameraNarrowDevice.designToFrame.f).toBe(328.125)
    const portraitDesign = { ...portrait, scaling: 'fit' } as const
    const framedPortrait = resolveGameViewportGeometry(panel, world, portraitDesign, portrait, '2d',
      DEFAULT_GAME_EDITOR_CAMERA, sampled)!
    const framedCenter = framedPortrait.worldToDesign.applyToPoint({ x: 730, y: 260 })
    expect(framedCenter.x).toBeCloseTo(540)
    expect(framedCenter.y).toBeCloseTo(960)
    expect(gameCamera2DWorldRect(world, portraitDesign, sampled).width).toBe(202.5)
    expect(framedPortrait.designToFrame.f).toBe(0)
  })

  it('projects the authored isometric dead zone into planar Scene coordinates while keeping bounds in the world plane', () => {
    const camera: GameCamera2D = {
      id: 'camera', name: 'Camera', x: 640, y: 400, viewHeight: 360,
      follow: { targetId: 'player', deadZone: { x: 80, y: 20 }, smoothingSeconds: 0,
        bounds: { kind: 'custom', x: 620, y: 360, width: 100, height: 60 } },
    }
    const guide = resolveGameCameraFollowGuides(world, '2.5d', camera, Matrix2D.identity())
    expect(guide?.deadZone).toEqual([{ x: 580, y: 420 }, { x: 660, y: 340 }, { x: 700, y: 380 }, { x: 620, y: 460 }])
    expect(guide?.bounds).toEqual([{ x: 620, y: 360 }, { x: 720, y: 360 }, { x: 720, y: 420 }, { x: 620, y: 420 }])
    expect(resolveGameCameraFollowGuides(world, '2d', { ...camera, follow: undefined }, Matrix2D.identity())).toBeUndefined()
  })

  it.each([undefined, { id: 'camera', name: 'Camera', x: 640, y: 260, viewHeight: 300 }])(
    'uses the player camera and exact 2.5D guide corners with camera %j', camera => {
      const display = { ...portrait, scaling: 'fit' } as const
      const preview = resolveGameViewportGeometry(panel, world, display, portrait, '2.5d', DEFAULT_GAME_EDITOR_CAMERA, camera, true)!
      const renderer = gameCamera2DWorldToDesign(world, display, camera, '2.5d')
      expect(preview.worldToDesign.toArray()).toEqual(renderer.toArray())
      const corners = gameCamera2DWorldCorners(world, display, camera, '2.5d')
      const expected = [{ x: 0, y: 0 }, { x: 540, y: 0 }, { x: 540, y: 960 }, { x: 0, y: 960 }]
      corners.forEach((corner, index) => {
        const frame = preview.designToFrame.applyToPoint(preview.worldToDesign.applyToPoint(corner))
        expect(frame.x).toBeCloseTo(expected[index].x)
        expect(frame.y).toBeCloseTo(expected[index].y)
      })
    },
  )
})
