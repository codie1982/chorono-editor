import { expect, it } from 'vitest'
import { cameraFromView, type ModelSceneLight } from '../source/modelSceneObjects'
import { viewFromSceneLight } from './sceneLightView'
import { modelViewPreset } from './viewPresets'
import type { ModelViewCamera } from './types'

it('views from the light position, including directional and coincident point targets, without editing the scene', () => {
  const camera: ModelViewCamera = { yaw: 0, pitch: 0, distance: 4, targetX: 0, targetY: 0, targetZ: 0, fov: 45, projection: 'perspective', orthoHeight: 2 }
  const light: ModelSceneLight = { id: 'light', name: 'Key', kind: 'light', lightType: 'spot', position: { x: 3, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 },
    intensity: 1, color: '#ffffff', shadows: false }
  const snapshot = structuredClone(light)
  expect(viewFromSceneLight(light, camera)).toMatchObject({ projection: 'perspective', yaw: 90, fov: 120, distance: 3 })
  expect(viewFromSceneLight({ ...light, lightType: 'directional' }, camera)).toMatchObject({ projection: 'orthographic', orthoHeight: 2 })
  expect(viewFromSceneLight({ ...light, lightType: 'point' }, camera)).toMatchObject({ yaw: 90, distance: 3, targetX: 0 })
  expect(viewFromSceneLight({ ...light, lightType: 'point', target: light.position }, { ...camera, yaw: 55, pitch: 30 }))
    .toMatchObject({ yaw: 0, pitch: 0, distance: 1, targetX: 3, targetY: 0, targetZ: -1 })
  const point = viewFromSceneLight({ ...light, lightType: 'point', target: light.position }, camera, modelViewPreset(camera, 'top'))
  expect(point).toMatchObject({ projection: 'perspective', pitch: 90, distance: 1 })
  expect(cameraFromView('probe', point).position.x).toBeCloseTo(light.position.x)
  expect(cameraFromView('probe', point).position.y).toBeCloseTo(light.position.y)
  expect(light).toEqual(snapshot)
})
