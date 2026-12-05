import { expect, it } from 'vitest'
import { cameraFromView, withSceneLightType } from '../source/modelSceneObjects'
import { modelDefaults } from '../source/modelDefaults'
import { ModelSceneObjectView } from './ModelSceneObjectView'
import { createSceneGuideGeometry } from './sceneGuideGeometry'

it('draws the configured camera aspect and Area coverage while exporting no guide geometry or fake Area light', () => {
  const camera = cameraFromView('shot', { ...modelDefaults().camera, projection: 'perspective', orthoHeight: 3 })
  const area = withSceneLightType({ kind: 'light', id: 'area', name: 'Softbox', color: '#ffffff', intensity: 3, shadows: false,
    position: { x: 1, y: 2, z: 3 }, target: { x: 1, y: 2, z: 0 } }, 'area')
  if (area.lightType !== 'area') throw new Error('Fixture must be an Area Light.')
  const coverage = { ...area, area: { width: 2, height: 1, range: 4, spread: 90 } }
  const geometry = createSceneGuideGeometry(coverage, 1), wide = createSceneGuideGeometry(camera, 2), square = createSceneGuideGeometry(camera, 1)
  geometry.computeBoundingBox(); wide.computeBoundingBox(); square.computeBoundingBox()
  expect(geometry.boundingBox?.max.x).toBeCloseTo(5)
  expect(geometry.boundingBox?.max.y).toBeCloseTo(4.5)
  expect(geometry.boundingBox?.min.z).toBeCloseTo(-4)
  expect(wide.boundingBox?.max.x).toBeCloseTo(square.boundingBox!.max.x * 2)

  const objects = new ModelSceneObjectView(), spot = withSceneLightType(area, 'spot')
  const point = withSceneLightType({ ...area, id: 'point', target: { x: 1, y: 2, z: -2 } }, 'point')
  const pointGuide = createSceneGuideGeometry(point, 1)
  pointGuide.computeBoundingBox()
  expect(pointGuide.boundingBox?.min.z).toBe(-5)
  pointGuide.dispose()
  objects.configure([point], { outputAspect: 1 })
  expect(objects.frameTarget(point.id)).toEqual(point.target)
  expect(objects.exportLights().children.map(light => light.type)).toEqual(['PointLight'])
  objects.configure([camera, coverage, { ...spot, id: 'spot' }], { outputAspect: 2, viewedId: camera.id })
  expect(objects.guide.root.children).toHaveLength(2)
  expect(objects.marker(camera.id)).toBeUndefined()
  expect(objects.exportLights().children.map(light => light.type)).toEqual(['SpotLight'])
  objects.configure([camera, coverage])
  expect(objects.guide.root.visible).toBe(false)
  expect(objects.markers.children).toHaveLength(0)
  expect(objects.lights.children).toHaveLength(0)
  objects.dispose(); geometry.dispose(); wide.dispose(); square.dispose()
})
