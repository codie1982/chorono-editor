import { expect, it } from 'vitest'
import { modelDefaults } from '../source/modelDefaults'
import { moveScenePointInView, projectScenePoint } from './sceneTargetProjection'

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
