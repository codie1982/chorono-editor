import { describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { newModelLayer, validateModel } from '../source/modelDefaults'
import { cameraFromView } from '../source/modelSceneObjects'
import { modelChannels } from './modelChannels'
import { sceneCameraRenderPath } from './modelSceneCameraChannels'
import { assertModelContentPatch } from './modelClipOwnership'
import '../../registry/bootstrap'

const camera = cameraFromView('shotA', { yaw: 25, pitch: 12, roll: 0, distance: 3,
  targetX: 0, targetY: 0, targetZ: 0, fov: 45, projection: 'perspective', orthoHeight: 3 })
const path = 'model3d.sceneObjects.objectsById.shotA.position.x'
const key = (id: string, timeMs: number, value: number) => ({ id, timeMs, value, easing: { type: 'linear' as const } })

describe('active scene camera clip', () => {
  it('resolves stable camera IDs and materializes an actual moving output camera', () => {
    const layer = newModelLayer('model', 'asset')
    layer.model3d = { ...layer.model3d!, version: 2, sceneObjects: { objects: [camera], activeCameraId: camera.id },
      animation: { version: 2, activeClipId: 'shot', clips: [{ id: 'shot', name: 'Camera move', durationMs: 1000,
        autoplay: false, loop: false, tracks: [{ target: `layers.content.${path}`, keyframes: [key('a', 0, camera.position.x), key('b', 1000, camera.position.x + 1)] }] }] } }
    validateModel(layer.model3d)
    expect(modelChannels(layer.model3d)).toContain(path)
    const source = { ...emptyScene(), layers: [layer] }
    expect(prepareRenderFrame(source, 500).scene.layers[0].model3d?.sceneObjects?.objects[0].position.x).toBeCloseTo(camera.position.x + .5)
    expect(source.layers[0].model3d?.sceneObjects?.objects[0]).toMatchObject({ position: { x: camera.position.x } })
    const edited = structuredClone(layer)
    ;(edited.model3d!.sceneObjects!.objects[0] as typeof camera).position.x += 2
    expect(() => assertModelContentPatch(layer, edited)).toThrow(/content clip/)
    const reordered = { ...layer.model3d, sceneObjects: { ...layer.model3d.sceneObjects!, objects: [
      cameraFromView('other', { yaw: 0, pitch: 0, roll: 0, distance: 4, targetX: 0, targetY: 0, targetZ: 0,
        fov: 45, projection: 'perspective', orthoHeight: 3 }), camera] } }
    expect(sceneCameraRenderPath(reordered, path)).toBe('model3d.sceneObjects.objects.1.position.x')
    expect(() => sceneCameraRenderPath({ ...reordered, sceneObjects: { ...reordered.sceneObjects, objects: [] } }, path)).toThrow(/missing/)
  })
})
