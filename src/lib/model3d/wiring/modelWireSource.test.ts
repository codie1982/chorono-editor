import { describe, expect, it } from 'vitest'
import type { ModelInventory } from '../content/types'
import { addPrimitive } from '../modeling/poly/primitiveSource'
import { modelDefaults, validateModel } from '../source/modelDefaults'
import { addSceneObject, cameraFromView, withSceneLightType } from '../source/modelSceneObjects'
import {
  assertModelWires, modelWireChannels, modelWireTargetPaths, orderedModelWireDrivers,
  pruneModelWires, withModelWire, withoutModelWire, type ModelWireConnection,
} from './modelWireSource'

const box = 'model3d.modeling.objectsById.box.position.x'
const sphere = 'model3d.modeling.objectsById.sphere.position.y'
const intensity = 'model3d.sceneObjects.objectsById.light.intensity'
const joint = (id: string) => `model3d.content.instances.primary.nodes.${id}.rotation.z`
const zero = { x: 0, y: 0, z: 0 }, unit = { x: 1, y: 1, z: 1 }
const inventory: ModelInventory = {
  revision: 'a'.repeat(64),
  nodes: ['n0', 'n1'].map(id => ({
    id, name: id, kind: 'Bone', parentId: id === 'n1' ? 'n0' : null, position: zero,
    rotation: zero, scale: unit, visible: true, materialIds: [],
  })),
  materials: {}, clips: [], textures: [], textureColorSpaces: [],
}

/** Build authored native placements, imported transforms and distinct light types. */
function fixture() {
  let data = addPrimitive(modelDefaults('asset'), inventory, 'box', 'box')
  data = addPrimitive(data, inventory, 'sphere', 'sphere')
  data = addSceneObject(data, cameraFromView('camera', { ...data.camera, projection: 'perspective', orthoHeight: 2.8 }))
  const lamp = { id: 'light', kind: 'light' as const, name: 'Lamp', position: unit, target: zero, intensity: 1, color: '#ffffff', shadows: false }
  data = addSceneObject(data, withSceneLightType(lamp, 'point'))
  return addSceneObject(data, withSceneLightType({ ...lamp, id: 'area' }, 'area'))
}

function wire(id: string, source: string, target: string, enabled = true): ModelWireConnection {
  return { id, source, target, enabled, multiplier: 1, offset: 0 }
}

describe('model-owned 3D Wire source', () => {
  it('catalogs numeric authored endpoints, preserving units and stable owner keys', () => {
    const data = fixture()
    const channels = new Map(modelWireChannels(data).map(channel => [channel.path, channel]))
    expect(channels.get(box)).toMatchObject({ group: 'Box', groupKey: 'model3d.modeling.objectsById.box', label: 'Position X', unit: 'm' })
    expect(channels.get('model3d.modeling.objectsById.box.geometry.width')).toMatchObject({ label: 'Geometry Width', unit: 'm' })
    expect(channels.get('model3d.sceneObjects.objectsById.camera.fov')).toMatchObject({ label: 'Field of view', unit: 'deg' })
    expect(channels.get(intensity)).toMatchObject({ label: 'Intensity', unit: '' })
    expect(channels.get(joint('n0'))).toMatchObject({ label: 'Rotation Z', unit: 'deg', groupKey: 'model3d.content.instances.primary.nodes.n0' })
    expect(channels.get('model3d.content.instances.primary.nodes.n0.scale.x')).toMatchObject({ label: 'Scale X', unit: '' })
    expect(channels.get('model3d.content.instances.primary.nodes.n0.position.x')).toMatchObject({ unit: 'glTF' })
    expect(channels.has('model3d.modeling.objectsById.box.visible')).toBe(false)
    expect(channels.has('model3d.sceneObjects.objectsById.light.color')).toBe(false)
    expect(channels.has('model3d.sceneObjects.objectsById.area.intensity')).toBe(false)
    expect(channels.has('model3d.content.instances.primary.nodes.n0.visible')).toBe(false)
  })

  it('excludes native GLB mixer channels without hiding the other channels on that node', () => {
    const data = fixture()
    data.content!.instances.primary.native = {
      clipId: 'c0', inMs: 0, outMs: 1000, speed: 1, loop: true, mode: 'play', timeMs: 0,
      channels: [{ nodeId: 'n0', field: 'rotation' }],
    }
    const paths = new Set(modelWireChannels(data).map(channel => channel.path))
    expect(paths.has(joint('n0'))).toBe(false)
    expect(paths.has(joint('n1'))).toBe(true)
    expect(paths.has('model3d.content.instances.primary.nodes.n0.position.z')).toBe(true)
  })

  it('keeps portable endpoints on rename and reorder, and removes connections with missing owners', () => {
    const forward = withModelWire(fixture(), wire('forward', box, sphere))
    const both = withModelWire(forward, wire('lightWire', sphere, intensity, false))
    const reopened = structuredClone(both)
    reopened.modeling = { ...reopened.modeling!, objects: reopened.modeling!.objects.toReversed().map(object => ({ ...object, name: 'Same name' })) }
    expect(() => validateModel(reopened)).not.toThrow()
    expect(pruneModelWires(reopened)).toBe(reopened)
    expect(modelWireTargetPaths(reopened)).toEqual(new Set([sphere]))
    const sameName = modelWireChannels(reopened).filter(channel => channel.group === 'Same name')
    expect(sameName.some(channel => channel.path === box)).toBe(true)
    expect(new Set(sameName.map(channel => channel.groupKey)).size).toBe(2)
    expect(withoutModelWire(reopened, 'missing')).toBe(reopened)
    expect(withoutModelWire(forward, 'forward')).not.toHaveProperty('wires')
    const deletingSphere = { ...reopened, modeling: { ...reopened.modeling!, objects: reopened.modeling!.objects.filter(object => object.id !== 'sphere') } }
    expect(pruneModelWires(deletingSphere)).not.toHaveProperty('wires')
    expect(both.wires?.connections).toHaveLength(2)
  })

  it('orders mixed legacy and model-level dependencies and rejects cycles and duplicate active writers', () => {
    const source = fixture()
    source.content!.parameters.follow = { target: joint('n1'), value: 0, name: 'Follow', type: 'number',
      min: -90, max: 90, wire: { source: joint('n0'), multiplier: 1, offset: 0 } }
    const downstream = withModelWire(source, wire('lightWire', joint('n1'), intensity))
    const full = withModelWire(downstream, wire('boneWire', box, joint('n0')))
    expect(orderedModelWireDrivers(full).map(driver => driver.kind === 'wire' ? driver.wire.id : driver.parameter.name))
      .toEqual(['boneWire', 'Follow', 'lightWire'])
    expect(() => withModelWire(full, wire('duplicate', sphere, joint('n1')))).toThrow(/active Wire or exposed input/)
    expect(() => withModelWire(full, wire('cycle', intensity, box))).toThrow(/cycle/)
    const disabled = withModelWire(full, wire('inactive', sphere, joint('n1'), false))
    expect(orderedModelWireDrivers(disabled)).toHaveLength(3)
    expect(() => withModelWire(disabled, wire('inactive', sphere, joint('n1')))).toThrow(/active Wire or exposed input/)
  })

  it('rejects loose or unsupported endpoint data before publishing', () => {
    const data = fixture()
    expect(() => withModelWire(data, wire('self', box, box))).toThrow(/distinct available/)
    expect(() => withModelWire(data, wire('foreign', 'model3d.modeling.objects.0.position.x', sphere))).toThrow(/distinct available/)
    expect(() => withModelWire(data, { ...wire('nonFinite', box, sphere), offset: Infinity })).toThrow(/Invalid 3D Wire/)
    const valid = withModelWire(data, wire('valid', box, sphere))
    expect(() => assertModelWires({ ...valid, wires: { ...valid.wires!, connections: [
      ...valid.wires!.connections, wire('valid', sphere, intensity),
    ] } })).toThrow(/Invalid 3D Wire/)
    expect(() => assertModelWires({ ...valid, wires: {
      version: 1, connections: Array.from({ length: 129 }, (_, i) => wire(`wire${i}`, box, sphere, false)),
    } })).toThrow(/Invalid 3D Wire source/)
  })
})
