import { expect, it } from 'vitest'
import { modelDefaults } from '../source/modelDefaults'
import { moveScenePointInView, projectScenePoint, scenePointGizmo } from './sceneTargetProjection'

it('keeps target dragging on the same view-depth plane in perspective and orthographic views', () => {
  const point = { x: .35, y: .25, z: .1 }, view = { ...modelDefaults().camera, orthoHeight: 3, roll: 35 }
  for (const projection of ['perspective', 'orthographic'] as const) {
    const camera = { ...view, projection }, screen = projectScenePoint(point, camera, 640, 480, .001, 1000)!
    const moved = projectScenePoint(moveScenePointInView(point, screen, 45, -12), camera, 640, 480, .001, 1000)!
    expect(moved.x).toBeCloseTo(screen.x + 45)
    expect(moved.y).toBeCloseTo(screen.y - 12)
    expect(moved.metresPerPixel).toBeCloseTo(screen.metresPerPixel)
  }
  expect(projectScenePoint(point, { ...view, projection: 'perspective' }, 640, 480, .001, .25)).toBeUndefined()
})

it('uses the perspective derivative at the selected point and retains a draggable depth axis', () => {
  const width = 640, height = 480, basis = modelDefaults().camera
  const view = { ...basis, projection: 'perspective' as const, orthoHeight: 3, yaw: 0, pitch: 0 }
  const point = { x: .5, y: .25, z: 0 }, delta = .0001
  const screen = projectScenePoint(point, view, width, height, .001, 1000)!
  const moved = projectScenePoint({ ...point, z: point.z + delta }, view, width, height, .001, 1000)!
  const handles = scenePointGizmo(screen, view, width, height)
  const axis = handles.axes.z
  expect((axis.x - screen.x) / handles.unitsPerHandle.z).toBeCloseTo((moved.x - screen.x) / delta, 2)
  expect((axis.y - screen.y) / handles.unitsPerHandle.z).toBeCloseTo((moved.y - screen.y) / delta, 2)

  const orthographic = { ...view, projection: 'orthographic' as const }
  const orthoScreen = projectScenePoint(point, orthographic, width, height, .001, 1000)!
  const ortho = scenePointGizmo(orthoScreen, orthographic, width, height)
  expect(ortho.unitsPerHandle.z).toBeCloseTo(65 * orthoScreen.metresPerPixel)
  expect(ortho.axes.z).not.toEqual(ortho.axes.x)
  expect(ortho.axes.z).not.toEqual(ortho.axes.y)
})
