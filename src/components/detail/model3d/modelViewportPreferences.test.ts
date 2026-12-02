import { expect, it } from 'vitest'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { viewportQuickMenuLayout } from './viewportQuickMenuLayout'
import { decodeModelViewportPreferences, viewportSplitRatio } from './modelViewportPreferences'

const camera: ModelViewCamera = { yaw: 0, pitch: 0, distance: 4, targetX: 0, targetY: 0, targetZ: 0, fov: 45, projection: 'perspective', orthoHeight: 2 }

it('bounds a resize in CSS pixels without overwriting the saved fraction', () => {
  expect(viewportSplitRatio(.3, 1000, 180)).toBe(.3)
  expect(viewportSplitRatio(.3, 450, 180)).toBe(.4)
  expect(viewportSplitRatio(.8, 300, 180)).toBe(.5)
  expect(viewportSplitRatio(NaN, 1000, 180)).toBe(.5)
})

it('restores pane-specific values and rejects invalid stored preferences independently', () => {
  const saved = JSON.stringify({ layout: 'four', ratios: { four: { x: .6, y: .7 } },
    panes: [{ camera: { ...camera, pitch: 90 }, preset: 'top', toolbar: 'left', display: 'wireframe' }, { camera: { distance: -3 }, sourceId: 'light', toolbar: 'bottom', display: 'constructor' }] })
  const restored = decodeModelViewportPreferences(saved, camera)
  expect(restored.layout).toBe('four')
  expect(restored.ratios.four).toEqual({ x: .6, y: .7 })
  expect(restored.panes).toHaveLength(4)
  expect(restored.panes[0]).toMatchObject({ camera: { pitch: 90 }, preset: 'top', toolbar: 'left', display: 'wireframe' })
  expect(restored.panes[1]).toMatchObject({ camera, sourceId: 'light', toolbar: 'bottom' })
  expect(restored.panes[1].display).toBeUndefined()
  expect(decodeModelViewportPreferences('{invalid', camera).layout).toBe('single')
  expect(decodeModelViewportPreferences('{"layout":"toString"}', camera).layout).toBe('single')
})

it('places the Space menu inside either pane size and centers it for an outside pointer', () => {
  const size = { width: 600, height: 400 }
  expect(viewportQuickMenuLayout(size, { x: 5, y: 398 })).toEqual({ left: 4, top: 132, width: 264, height: 264, radial: true })
  expect(viewportQuickMenuLayout(size, { x: 601, y: 200 })).toEqual(viewportQuickMenuLayout(size))
  const compact = viewportQuickMenuLayout({ width: 185, height: 140 }, { x: 180, y: 2 })
  expect(compact).toEqual({ left: 4, top: 4, width: 177, height: 132, radial: false })
})
