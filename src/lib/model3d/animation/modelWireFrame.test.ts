import { describe, expect, it } from 'vitest'
import { emptyScene, newTimeline } from '../../defaults'
import { ModelClipDraft } from '../../editor/detail/ModelClipDraft'
import type { OverrideMap } from '../../evaluator'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import '../../registry/bootstrap'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import type { ModelInventory } from '../content/types'
import { withModelContent } from '../content/modelContent'
import { addPrimitive } from '../modeling/poly/primitiveSource'
import { newModelLayer, validateModel } from '../source/modelDefaults'
import { addSceneObject, cameraFromView, type ModelPunctualLight } from '../source/modelSceneObjects'
import { evaluateModelDetailFrame } from './evaluateModelDetailFrame'
import { modelParameterFrame } from './modelContentClock'

const inventory: ModelInventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const boxX = 'model3d.modeling.objectsById.box.position.x'
const sphereY = 'model3d.modeling.objectsById.sphere.position.y'
const lightIntensity = 'model3d.sceneObjects.objectsById.lamp.intensity'
const cameraX = 'model3d.sceneObjects.objectsById.camera.position.x'
const light: ModelPunctualLight = { id: 'lamp', name: 'Key light', kind: 'light', lightType: 'point',
  position: { x: 3, y: 4, z: 5 }, target: { x: 0, y: 0, z: 0 }, color: '#ffffff', intensity: 2, shadows: false }

describe('shared 3D Wire frame', () => {
  it('projects a keyframed object chain into an identical private viewport and portable render frame', () => {
    const layer = newModelLayer('model', 'asset')
    const withBox = addPrimitive(layer.model3d!, inventory, 'box', 'box')
    const data = addSceneObject(addPrimitive(withBox, inventory, 'sphere', 'sphere'), light)
    data.wires = { version: 1, connections: [
      { id: 'light_follow', enabled: true, source: sphereY, target: lightIntensity, multiplier: 2, offset: 0 },
      { id: 'sphere_follow', enabled: true, source: boxX, target: sphereY, multiplier: 3, offset: 1 },
    ] }
    data.animation = { version: 2, activeClipId: 'move', clips: [{
      ...newTimeline(), id: 'move', name: 'Move source', layerIds: ['content'], durationMs: 1000, loop: false,
      tracks: [{ target: `layers.content.${boxX}`, keyframes: [
        { id: 'start', timeMs: 0, value: -2, easing: { type: 'linear' } },
        { id: 'end', timeMs: 1000, value: 6, easing: { type: 'linear' } },
      ] }],
    }] }
    // Reverse object order after assigning the Wire endpoints to prove stable
    // IDs survive in both the portable source and projected frame.
    layer.model3d = { ...data, modeling: { ...data.modeling!, objects: [...data.modeling!.objects].reverse() } }
    validateModel(layer.model3d)
    const source = { ...emptyScene(), layers: [layer] }
    const snapshot = JSON.stringify(source)
    const loaded = parseSceneJson(snapshot, true)
    const draft = new ModelClipDraft(source, layer)
    const viewport = evaluateModelDetailFrame(draft.initial, layer.id, 500)
    const render = prepareRenderFrame(loaded, 500)

    for (const frame of [viewport.layer, render.scene.layers[0]]) {
      expect(frame.model3d?.modeling?.objects.map(object => [object.id, object.position])).toEqual([
        ['sphere', { x: 0, y: 7, z: 0 }], ['box', { x: 2, y: 0, z: 0 }],
      ])
      expect(frame.model3d?.sceneObjects?.objects).toEqual([{ ...light, intensity: 14 }])
      expect(frame.model3d?.modeling).not.toHaveProperty('objectsById')
    }
    expect(render.overrides.get('layers.model.model3d.modeling.objects.0.position.y')).toBe(7)
    expect(render.overrides.get('layers.model.model3d.sceneObjects.objects.0.intensity')).toBe(14)
    expect(render.overrides.has(`layers.model.${sphereY}`)).toBe(false)
    expect(JSON.stringify(source)).toBe(snapshot)
  })

  it('orders mixed legacy drivers before and after scene wires using their sampled values', () => {
    const layer = newModelLayer('model', 'asset')
    const rotationChannels = ['n0', 'n1', 'n2'].map(id => `model3d.content.instances.primary.nodes.${id}.rotation.x`)
    const [rootRotation, middleRotation, tipRotation] = rotationChannels
    const zero = { x: 0, y: 0, z: 0 }, scale = { x: 1, y: 1, z: 1 }
    const nodes = ['n0', 'n1', 'n2'].map((id, index) => ({ id, parentId: index ? `n${index - 1}` : null,
      name: id, kind: 'Bone', materialIds: [], position: zero, rotation: zero, scale, visible: true }))
    const data = addSceneObject(withModelContent(layer.model3d!, { ...inventory, nodes }), light)
    data.content!.parameters = {
      legacy_root: { name: 'Manual root rotation', target: rootRotation, type: 'number', min: -90, max: 90, value: 60 },
      legacy_tip: { name: 'Follow middle rotation', target: tipRotation, type: 'number', min: -90, max: 90, value: 0,
        wire: { source: middleRotation, multiplier: .5, offset: 8 } },
    }
    data.wires = { version: 1, connections: [
      { id: 'light_follow', enabled: true, source: tipRotation, target: lightIntensity, multiplier: 1, offset: 0 },
      { id: 'middle_follow', enabled: true, source: rootRotation, target: middleRotation, multiplier: .5, offset: 0 },
    ] }
    layer.model3d = data
    validateModel(data)
    const scene = { ...emptyScene(), layers: [layer] }
    // A previously evaluated manual input can differ from its authored 60°.
    const base: OverrideMap = new Map([['layers.model.model3d.content.parameters.legacy_root.value', 40]])
    const sampled = modelParameterFrame(scene, base)
    expect(sampled.get(`layers.model.${rootRotation}`)).toBe(40)
    expect(sampled.get(`layers.model.${middleRotation}`)).toBe(20)
    expect(sampled.get(`layers.model.${tipRotation}`)).toBe(18)
    expect(sampled.get('layers.model.model3d.sceneObjects.objects.0.intensity')).toBe(18)
    expect(base.size).toBe(1)
    expect(data.content?.parameters.legacy_root.value).toBe(60)
  })

  it('projects a stable camera address supplied at the detail playhead without changing the input map', () => {
    const layer = newModelLayer('model', 'asset')
    const camera = cameraFromView('camera', { ...layer.model3d!.camera, projection: 'perspective', orthoHeight: 3 })
    const data = addSceneObject(addSceneObject(layer.model3d!, light), camera)
    data.wires = { version: 1, connections: [
      { id: 'light_follows_camera', enabled: true, source: cameraX, target: lightIntensity, multiplier: 2, offset: 0 },
    ] }
    layer.model3d = data
    validateModel(data)
    const base: OverrideMap = new Map([[`layers.model.${cameraX}`, 3]])
    const frame = evaluateModelDetailFrame({ ...emptyScene(), layers: [layer] }, layer.id, 250, base)
    expect(frame.layer.model3d?.sceneObjects?.objects).toEqual([{ ...light, intensity: 6 }, { ...camera, position: { ...camera.position, x: 3 } }])
    expect(frame.overrides.has(`layers.model.${cameraX}`)).toBe(false)
    expect(Array.from(base)).toEqual([[`layers.model.${cameraX}`, 3]])
  })
})
