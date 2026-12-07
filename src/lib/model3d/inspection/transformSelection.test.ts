import { modelMovePlaneDelta, projectModelMovePlane } from './modelMovePlane'
import { describe, expect, it } from 'vitest'
import { modelDefaults, newModelLayer, validateModel } from '../source/modelDefaults'
import { withModelContent } from '../content/modelContent'
import type { ModelInventory } from '../content/types'
import { addPrimitive, PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { transformSelection } from './transformSelection'
import { MODEL_INSTANCE_NODE_ID } from './modelSelection'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'

const inventory: ModelInventory = { revision: 'a'.repeat(64), nodes: [{ id: 'n0', parentId: null, name: 'Part', kind: 'Mesh',
  position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, visible: true, materialIds: [] }],
  clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = () => addPrimitive(withModelContent(modelDefaults('asset'), inventory), inventory, 'box', 'boxA')

describe('3D viewport source transforms', () => {
  it('moves and rotates the selected primitive without changing its geometry or baseline', () => {
    const original = source(), selection = { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'boxA' }
    const moved = transformSelection(original, selection, 'move', 'z', 2)
    const rotated = transformSelection(moved, selection, 'rotate', 'y', 90)
    const scaled = transformSelection(rotated, selection, 'scale', 'x', 1.5)
    expect(scaled.modeling!.objects[0]).toMatchObject({ geometry: { width: 1, height: 1, depth: 1 }, position: { z: 2 }, rotation: { y: 90 }, scale: 1.5 })
    expect(original.modeling!.objects[0]).toMatchObject({ position: { z: 0 }, rotation: { y: 0 }, scale: 1 })
    expect(scaled.content).toBe(original.content)
    expect(() => validateModel(scaled)).not.toThrow()
  })

  it('edits imported node XYZ independently of primitive state', () => {
    const original = source(), selection = { instanceId: 'primary', nodeId: 'n0' }
    const moved = transformSelection(original, selection, 'move', 'x', .25)
    const rotated = transformSelection(moved, selection, 'rotate', 'z', 15)
    const scaled = transformSelection(rotated, selection, 'scale', 'y', 1.2)
    expect(scaled.content!.instances.primary.nodes.n0).toMatchObject({ position: { x: .25 }, rotation: { z: 15 }, scale: { x: 1, y: 1.2, z: 1 } })
    expect(scaled.modeling).toBe(original.modeling)
    expect(original.content!.instances.primary.nodes.n0).toMatchObject({ position: { x: 0 }, rotation: { z: 0 }, scale: { y: 1 } })
    expect(() => validateModel(scaled)).not.toThrow()
  })

  it('promotes a raw GLB import on its first assembly edit and round trips independent placement', () => {
    const original = modelDefaults('asset'), assembly = { instanceId: 'primary', nodeId: MODEL_INSTANCE_NODE_ID }
    expect(transformSelection(original, assembly, 'move', 'x', 0, inventory)).toBe(original)
    expect(transformSelection(original, assembly, 'scale', 'z', 1, inventory)).toBe(original)
    const moved = transformSelection(original, assembly, 'move', 'x', 2, inventory)
    const rotated = transformSelection(moved, assembly, 'rotate', 'z', 90)
    const scaled = transformSelection(rotated, assembly, 'scale', 'y', 2)
    const part = { instanceId: 'primary', nodeId: 'n0' }
    const edited = transformSelection(scaled, part, 'scale', 'z', 1.5)
    const scene = emptyScene()
    scene.layers = [{ ...newModelLayer('model', 'asset'), model3d: edited }]
    const reopened = parseSceneJson(JSON.stringify(scene), true).layers[0].model3d!
    expect(reopened).toMatchObject({
      version: 3, position: original.position, rotation: original.rotation, scale: original.scale,
      content: { instances: { primary: { position: { x: 2, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 90 },
        scale: 2, nodes: { n0: { position: inventory.nodes[0].position, scale: { x: 1, y: 1, z: 1.5 } } } } } },
    })
    expect(original.content).toBeUndefined()
    expect(scaled.content!.instances.primary.nodes).toBe(rotated.content!.instances.primary.nodes)
    const frozen = structuredClone(scaled)
    frozen.content!.instances.primary.frozen = true
    expect(() => transformSelection(frozen, assembly, 'move', 'y', 1)).toThrow('Unfreeze')
  })

  it('keeps oriented assembly and node edits on their own placement after legacy import hydration', () => {
    const original = modelDefaults('asset'), selection = { instanceId: 'primary', nodeId: MODEL_INSTANCE_NODE_ID }
    const moved = transformSelection(original, selection, 'move', 'x', 2, inventory, { direction: { x: 0, y: 1, z: 0 } })
    expect(moved.content!.instances.primary.position).toEqual({ x: 0, y: 2, z: 0 })
    const node = { instanceId: 'primary', nodeId: 'n0' }
    const edited = transformSelection(moved, node, 'move', 'x', 3, undefined, { direction: { x: 0, y: 0, z: 1 } })
    expect(edited.content!.instances.primary.nodes.n0.position).toEqual({ x: 0, y: 0, z: 3 })
    expect(edited.content!.instances.primary.position).toEqual({ x: 0, y: 2, z: 0 })
    expect(original.content).toBeUndefined()
    expect(moved.content!.instances.primary.nodes.n0.position).toEqual({ x: 0, y: 0, z: 0 })
    expect(() => validateModel(edited)).not.toThrow()
  })

  it('rejects missing references and invalid scale factors before a source write', () => {
    const data = source()
    expect(() => transformSelection(data, { instanceId: 'primary', nodeId: 'missing' }, 'move', 'x', 1)).toThrow('no longer available')
    expect(() => transformSelection(data, { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'missing' }, 'move', 'x', 1)).toThrow('no longer exists')
    expect(() => transformSelection(data, { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'boxA' }, 'scale', 'x', 0)).toThrow('Invalid')
    expect(() => transformSelection(data, { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'boxA' }, 'rotate', 'y', NaN)).toThrow('Invalid')
  })
})


it('inverts nonorthogonal plane axes in local units and excludes an edge-on plane', () => {
  const gizmo = { origin: { x: 20, y: 30 }, axes: { x: { x: 85, y: 30 }, y: { x: 37, y: -30 }, z: { x: -40, y: 31 } },
    unitsPerHandle: { x: 2, y: 3, z: 1 }, screenRadius: 65, localUnitsPerPresentation: 1 }
  expect(modelMovePlaneDelta(gizmo, 'xy', 48, -15)[0]).toBeCloseTo((48 - 17 * .25) * 2 / 65)
  expect(modelMovePlaneDelta(gizmo, 'xy', 48, -15)[1]).toBeCloseTo(.75)
  expect(projectModelMovePlane(gizmo, 'xz')).toBeUndefined()
})
