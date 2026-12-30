import { DirectionalLight, PointLight, SpotLight, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { moveModelScenePivot, transformSelection } from '../inspection/transformSelection'
import { ModelSceneObjectView } from '../render/ModelSceneObjectView'
import { modelDefaults, newModelLayer } from './modelDefaults'
import { MODEL_LIGHT_TYPES, addSceneObject, assertSceneObjects, withSceneLightType } from './modelSceneObjects'
import { dragLightPosition, dragLightTarget, effectiveSceneLightTarget, rotateSceneLight } from './modelLightAim'
import { modelAimDistance } from './modelAim'

const source = { kind: 'light' as const, id: 'key', name: 'Key', color: '#fffafa', intensity: 3, shadows: false,
  position: { x: 1, y: 2, z: 4 }, target: { x: 1, y: 2, z: 1 } }

describe('authored light aim', () => {
  it.each(MODEL_LIGHT_TYPES)('moves the %s body and target independently and rotates about the body', type => {
    const light = withSceneLightType(source, type)
    const authored = addSceneObject(modelDefaults(), light)
    const selection = { instanceId: '@scene', nodeId: light.id }
    const moved = transformSelection(authored, selection, 'move', 'x', 1).sceneObjects!.objects[0]
    if (moved.kind !== 'light') throw Error('Expected light')
    expect(moved.position.x).toBe(2)
    expect(moved.target).toBe(light.target)
    const aimed = moveModelScenePivot(moved, 'target', { ...light.target, y: 4 })
    if (aimed.kind !== 'light') throw Error('Expected light')
    expect(aimed.target.y).toBe(4)
    expect(aimed.position).toBe(moved.position)
    const rotated = transformSelection(authored, selection, 'rotate', 'y', 90).sceneObjects!.objects[0]
    if (rotated.kind !== 'light') throw Error('Expected light')
    expect(rotated.position).toBe(light.position)
    expect(rotated.target.x).toBeCloseTo(-2)
    expect(rotated.target.y).toBe(2)
    expect(rotated.target.z).toBeCloseTo(4)
    expect(modelAimDistance(rotated.position, rotated.target)).toBeCloseTo(3)
    expect(dragLightPosition(light, light.target)).toBe(light)
    expect(dragLightTarget(light, light.position)).toBe(light)
    expect(dragLightTarget(light, { ...light.target, x: 10e6 })).toBe(light)
    expect(rotateSceneLight(light, 'z', 15)).toBe(light)
    expect(rotateSceneLight(light, 'x', 360)).toBe(light)
    expect(transformSelection(authored, selection, 'scale', 'x', 2)).toBe(authored)
    assertSceneObjects({ objects: [rotated] })
  })

  it('keeps a minimum-radius Area aim editable through all world-axis angles', () => {
    const light = withSceneLightType({ ...source, position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: -.1 } }, 'area')
    for (const degrees of [7, 15, 37, 80, 101, 169]) {
      const rotated = rotateSceneLight(light, 'y', degrees)
      const radians = degrees * Math.PI / 180
      expect(rotated.target.x).toBeCloseTo(-.1 * Math.sin(radians), 11)
      expect(rotated.target.z).toBeCloseTo(-.1 * Math.cos(radians), 11)
      assertSceneObjects({ objects: [rotated] })
    }
  })

  it('resolves old coincident aim for inspection only and round-trips a committed rotation', () => {
    const legacy = withSceneLightType({ ...source, target: source.position }, 'point')
    expect(effectiveSceneLightTarget(legacy)).toEqual({ x: 1, y: 2, z: 3 })
    expect(effectiveSceneLightTarget({ ...legacy, position: { x: 0, y: 0, z: -1e6 }, target: { x: 0, y: 0, z: -1e6 } })).toEqual({ x: 0, y: 0, z: -999999 })
    expect(legacy.target).toBe(legacy.position)
    expect(rotateSceneLight(legacy, 'y', 0)).toBe(legacy)
    const rotated = rotateSceneLight(legacy, 'y', 90)
    expect(rotated.target.x).toBeCloseTo(0)
    expect(rotated.target.z).toBeCloseTo(4)
    const scene = emptyScene()
    scene.layers = [{ ...newModelLayer('three'), model3d: addSceneObject(modelDefaults(), rotated) }]
    expect(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d?.sceneObjects?.objects).toEqual([rotated])
  })

  it('sends the aimed spot and directional lights to render/export and leaves point emission unchanged', () => {
    const view = new ModelSceneObjectView()
    try {
      const lights = MODEL_LIGHT_TYPES.map(type => rotateSceneLight(withSceneLightType({ ...source, id: type }, type), 'y', 90))
      view.configure(lights)
      const output = view.exportLights()
      output.updateMatrixWorld(true)
      expect(output.children.map(light => light.type).sort()).toEqual(['DirectionalLight', 'PointLight', 'SpotLight'])
      for (const light of output.children) {
        expect(light.position.toArray()).toEqual([1, 2, 4])
        if (light instanceof DirectionalLight || light instanceof SpotLight) {
          const direction = light.target.getWorldPosition(new Vector3()).sub(light.position).normalize()
          expect(direction.x).toBeCloseTo(-1)
          expect(direction.y).toBeCloseTo(0)
          expect(direction.z).toBeCloseTo(0)
        } else if (light instanceof PointLight) {
          expect(light.quaternion.toArray()).toEqual([0, 0, 0, 1])
        }
      }
    } finally { view.dispose() }
  })
})
