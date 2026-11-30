import { describe, expect, it } from 'vitest'
import { modelDefaults, validateModel } from './modelDefaults'
import { addSceneObject, assertSceneObjects, cameraFromView, updateSceneObject, viewFromCamera, withSceneLightType } from './modelSceneObjects'
import { dragCameraTarget, orientFreeCamera, rotateFreeCamera } from './modelCameraAim'
import { transformSelection } from '../inspection/transformSelection'
import { modelSceneDeletionTargets, removeModelSceneObjects } from './modelSceneDeletion'
import { buildModelSceneTree } from '../inspection/modelSceneTree'
import { emptyScene } from '../../defaults'
import { newModelLayer } from './modelDefaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'

describe('authored 3D camera and light objects', () => {
  it('keeps stable IDs and camera pose through source edits and deletion', () => {
    const base = modelDefaults()
    const view = { ...base.camera, roll: 30, projection: 'perspective' as const, orthoHeight: 2.8 }
    const first = cameraFromView('cam_a', view)
    const next = addSceneObject(addSceneObject(base, first), cameraFromView('cam_b', { ...view, yaw: -45 }))
    expect(next.sceneObjects?.activeCameraId).toBe('cam_a')
    expect(viewFromCamera(first).yaw).toBeCloseTo(view.yaw)
    expect(viewFromCamera(first).pitch).toBeCloseTo(view.pitch)
    const renamed = updateSceneObject(next, 'cam_b', object => ({ ...object, name: 'Detail' }))
    expect(next.sceneObjects?.objects[1].name).toBe('Camera')
    const targets = modelSceneDeletionTargets(renamed, [{ instanceId: '@scene', nodeId: 'cam_a' }])
    expect(removeModelSceneObjects(renamed, targets).sceneObjects?.activeCameraId).toBe('cam_b')
    validateModel(renamed)
    const scene = emptyScene(); scene.layers = [{ ...newModelLayer('three'), model3d: renamed }]
    expect(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d?.sceneObjects).toEqual(renamed.sceneObjects)
    expect(buildModelSceneTree('Scene', renamed, undefined, () => undefined).children[0].children.find(group => group.id === 'group:cameras')?.children.map(item => item.name)).toEqual(['Camera', 'Detail'])
  })

  it('rejects a degenerate camera, duplicate identity and invalid light', () => {
    const base = modelDefaults(), view = { ...base.camera, projection: 'perspective' as const, orthoHeight: 2.8 }
    const camera = cameraFromView('cam_a', view)
    expect(() => assertSceneObjects({ objects: [{ ...camera, position: camera.target }] })).toThrow(/camera/)
    expect(() => assertSceneObjects({ objects: [camera, camera] })).toThrow(/identity/)
    expect(() => assertSceneObjects({ objects: [{ kind: 'light', id: 'light_a', name: 'Light', lightType: 'point',
      position: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 0, z: 0 }, color: 'red', intensity: 2, shadows: false }] })).toThrow(/light/)
  })

  it('keeps a targeted camera aimed at a world point and moves a free camera with its look direction', () => {
    const base = modelDefaults()
    const original = cameraFromView('shot', { ...base.camera, projection: 'perspective', orthoHeight: 2.8, yaw: 0, pitch: 0 })
    const selected = { instanceId: '@scene', nodeId: original.id }
    const movedTargeted = transformSelection(addSceneObject(base, original), selected, 'move', 'x', 2).sceneObjects!.objects[0]
    expect(movedTargeted).toMatchObject({ position: { x: 2 }, target: original.target })
    const free = { ...original, aim: 'free' as const }
    const movedFree = transformSelection(addSceneObject(base, free), selected, 'move', 'x', 2).sceneObjects!.objects[0]
    expect(movedFree).toMatchObject({ position: { x: 2 }, target: { x: 2 } })
    expect(orientFreeCamera(free, 90, 0)).toMatchObject({ position: free.position, target: { x: -3.5 } })
    const rolled = rotateFreeCamera(free, 'z', 35)
    expect(rolled.position).toEqual(free.position)
    expect(rolled.target).toEqual(free.target)
    expect(rolled.roll).toBeCloseTo(35)
    expect(dragCameraTarget(original, original.position)).toBe(original)
    expect(dragCameraTarget(free, { x: 1, y: 1, z: 1 })).toBe(free)
    expect(dragCameraTarget(original, { x: 1, y: 0, z: 0 })).toMatchObject({ target: { x: 1 }, position: original.position })
  })

  it('validates and round-trips free-camera orientation and Area coverage parameters', () => {
    const base = modelDefaults(), position = { x: 0, y: 1, z: 0 }
    const camera = { ...cameraFromView('free', { ...base.camera, projection: 'orthographic', orthoHeight: 3 }), aim: 'free' as const }
    const light = withSceneLightType({ id: 'area', name: 'Softbox', kind: 'light', position, target: position, color: '#fffafa', intensity: 3, shadows: false }, 'area')
    if (light.lightType !== 'area') throw new Error('Fixture must be an Area Light.')
    expect(light.target).not.toEqual(light.position)
    const authored = addSceneObject(addSceneObject(base, camera), { ...light, area: { width: 1.5, height: .8, spread: 65, range: 5 } })
    const scene = emptyScene(); scene.layers = [{ ...newModelLayer('three'), model3d: authored }]
    expect(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d?.sceneObjects).toEqual(authored.sceneObjects)
    expect(() => assertSceneObjects({ objects: [{ ...light, area: { ...light.area, spread: 180 } }] })).toThrow(/coverage/)
    expect(() => assertSceneObjects({ objects: [{ ...light, target: position }] })).toThrow(/direction/)
  })
})
