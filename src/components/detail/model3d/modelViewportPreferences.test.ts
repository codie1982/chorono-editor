import { expect, it } from 'vitest'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { viewportQuickMenuLayout } from './viewportQuickMenuLayout'
import { decodeModelViewportDefaults, decodeModelViewportPreferences, resolveModelViewportDefaults, viewportSplitRatio } from './modelViewportPreferences'
import { ModelViewportLayoutState } from './useModelViewportLayoutState'
import { defaultModelSnap } from '@/lib/model3d/modeling/object-tools/modelSnapSettings'

const camera: ModelViewCamera = { yaw: 0, pitch: 0, distance: 4, targetX: 0, targetY: 0, targetZ: 0, fov: 45, projection: 'perspective', orthoHeight: 2 }

it('edits the active pane snap preference independently of a mounted viewport', () => {
  const state = new ModelViewportLayoutState(decodeModelViewportPreferences(null, camera))
  state.setLayout('columns')
  state.activate(1)
  const previous = state.getSnapshot()
  state.patchPane(previous.active, { snap: { ...defaultModelSnap, enabled: true } })
  expect(previous.preferences.panes[1].snap).toBeUndefined()
  expect(state.getSnapshot().preferences.panes[0].snap).toBeUndefined()
  state.setLayout('single')
  expect(state.getSnapshot().active).toBe(0)
  state.setLayout('columns')
  expect(state.getSnapshot().preferences.panes[1].snap?.enabled).toBe(true)
})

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

it('inherits profile changes and keeps only explicit overrides through a pane round trip', () => {
  const defaults = decodeModelViewportDefaults('{"projection":"orthographic","toolbar":"bottom","display":"wireframe","showGrid":false}')
  const newProfile = decodeModelViewportPreferences(null, camera)
  const explicit = { ...newProfile.panes[0], camera, display: 'shaded', showGrid: true }
  const values = decodeModelViewportPreferences(JSON.stringify({ ...newProfile, panes: [explicit, { camera }] }), camera)
  expect(resolveModelViewportDefaults(values.panes[0], defaults, camera.projection)).toEqual({
    projection: 'orthographic', toolbar: 'bottom', display: 'shaded', showGrid: true,
  })
  expect(resolveModelViewportDefaults(values.panes[1], defaults, camera.projection)).toEqual(defaults)
  expect(resolveModelViewportDefaults({ ...values.panes[0], display: undefined, showGrid: undefined }, defaults, camera.projection)).toEqual(defaults)
  const legacy = decodeModelViewportPreferences(JSON.stringify({ panes: [{ camera, toolbar: 'top', display: 'material' }] }), camera)
  expect(resolveModelViewportDefaults(legacy.panes[0], defaults, camera.projection)).toEqual({
    projection: 'perspective', toolbar: 'top', display: 'material', showGrid: false,
  })
})

it('retains independent valid visual and snap fields without accepting unsafe distances', () => {
  const saved = decodeModelViewportPreferences(JSON.stringify({ version: 2, panes: [
    { camera, showGrid: false, frameShape: 'output', clipNear: .5, clipFar: 500, snap: { enabled: true, gridStepMeters: .025, radiusPx: 20 } },
    { camera, showGrid: 'false', safeArea: true, clipNear: 3, clipFar: 2, snap: { enabled: 'true', angleDegrees: 0, scalePercent: 120, vertices: false } },
  ] }), camera)
  expect(saved.panes[0]).toMatchObject({ showGrid: false, frameShape: 'output', clipNear: .5, clipFar: 500,
    snap: { enabled: true, gridStepMeters: .025, radiusPx: 20 } })
  expect(saved.panes[1]).toMatchObject({ showGrid: undefined, safeArea: true, clipNear: undefined, clipFar: undefined,
    snap: { enabled: false, vertices: false } })
  expect(saved.panes[1].snap?.angleDegrees).toBeUndefined()
  expect(saved.panes[1].snap?.scalePercent).toBeUndefined()
})

it('keeps the pane transform axes separate from the shared cursor profile', () => {
  const pane = decodeModelViewportPreferences('{"version":2,"panes":[{"transformSpace":"view"},{"transformSpace":"constructor"}]}', camera)
  expect(pane.panes.map(value => value.transformSpace)).toEqual(['view', undefined, undefined, undefined])
  const profile = decodeModelViewportDefaults('{"cursor":{"size":36,"crosshair":true,"snapMarks":false,"highlight":"yes"}}')
  expect(profile.cursor).toEqual({ size: 36, contextual: true, highlight: true, snapMarks: false, crosshair: true })
  expect(decodeModelViewportDefaults('{"cursor":{"size":1000}}').cursor?.size).toBe(24)
})

it('places the Space menu inside either pane size and centers it for an outside pointer', () => {
  const size = { width: 600, height: 400 }
  expect(viewportQuickMenuLayout(size, { x: 5, y: 398 })).toEqual({ left: 4, top: 132, width: 264, height: 264, radial: true })
  expect(viewportQuickMenuLayout(size, { x: 601, y: 200 })).toEqual(viewportQuickMenuLayout(size))
  const compact = viewportQuickMenuLayout({ width: 185, height: 140 }, { x: 180, y: 2 })
  expect(compact).toEqual({ left: 4, top: 4, width: 177, height: 132, radial: false })
})
