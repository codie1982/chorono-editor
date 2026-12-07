import { describe, expect, it } from 'vitest'
import type { Model3DResource } from '../types'
import type { ModelInventory } from '../content/types'
import { modelDefaults, validateModel } from '../source/modelDefaults'
import { addPrimitive } from '../modeling/poly/primitiveSource'
import { buildModelSceneTree, rigSceneGroupSelection, searchModelSceneTree } from './modelSceneTree'
import { setModelTreeFlag, setModelTreeVisibility } from '../source/modelVisibility'
import { MODEL_INSTANCE_NODE_ID, modelSelectionKey, rigViewportSelections, selectableModelObjects } from './modelSelection'
import { emptyScene } from '../../defaults'
import { newModelLayer } from '../source/modelDefaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { addSceneObject, cameraFromView, MODEL_LIGHT_TYPES, updateSceneObject, withSceneLightType } from '../source/modelSceneObjects'

const node = (id: string, parentId: string | null) => ({ id, parentId, name: id === 'n0' ? 'Assembly' : 'Cube', kind: 'Mesh', materialIds: ['m0'],
  position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, visible: true })
const inventory: ModelInventory = { revision: '0'.repeat(64), nodes: [node('n0', null), node('n1', 'n0')], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const resource = { inventory, bytes: 0, draw: () => {}, dispose: () => {} } as Model3DResource
const lookup = () => undefined

describe('3D Scene Explorer hierarchy and visibility', () => {
  it('isolates mixed Rig selections and resolves collections without collecting scene helpers', () => {
    const visible = addPrimitive(modelDefaults('asset'), inventory, 'box', 'boxA')
    const withBoxes = addPrimitive(visible, inventory, 'box', 'boxB')
    const model = setModelTreeVisibility(withBoxes, { kind: 'primitive', instanceId: '@primitive', nodeId: 'boxB', visible: true }, false, inventory)
    const camera = cameraFromView('rigCamera', { ...model.camera, projection: 'perspective', orthoHeight: 3 }, 'Camera')
    const tree = buildModelSceneTree('Rig', addSceneObject(model, camera), resource, lookup)
    const assembly = { instanceId: 'primary', nodeId: MODEL_INSTANCE_NODE_ID }
    const box = { instanceId: '@primitive', nodeId: 'boxA' }
    expect(rigSceneGroupSelection(tree.children[0])).toEqual([assembly, box])
    const character = { ...inventory, nodes: [...inventory.nodes, { ...node('n2', null), kind: 'Bone' }] }
    const importedJoint = { instanceId: 'primary', nodeId: 'n2' }
    expect(rigViewportSelections([box, importedJoint, assembly, { instanceId: '@scene', nodeId: 'rigCamera' }],
      id => id === 'primary' ? character : undefined)).toEqual([box, assembly])
  })

  it('keeps nested imported nodes, geometry and material under their collection', () => {
    const tree = buildModelSceneTree('My Scene', modelDefaults('asset'), resource, lookup)
    expect(tree.children[0].name).toBe('My Scene')
    const group = tree.children[0].children.find(item => item.id === 'group:models')!
    const imported = group.children.find(item => item.kind === 'instance')!
    expect(imported.children[0].children[0].name).toBe('Cube')
    expect(imported.children[0].children[0].children[0].children[0].name).toBe('Material m0')
    const search = searchModelSceneTree(tree, 'Cube')!
    expect(search.children[0].children.map(item => item.id)).toEqual(['group:models'])
    expect(search.children[0].children[0].children[0].children[0].children[0].name).toBe('Cube')
  })

  it('selects an imported assembly independently of its glTF root node', () => {
    const data = modelDefaults('asset')
    const assembly = { instanceId: 'primary', nodeId: MODEL_INSTANCE_NODE_ID }
    const part = { instanceId: 'primary', nodeId: 'n0' }
    const keys = new Set([modelSelectionKey(assembly)])
    const tree = buildModelSceneTree('Scene', data, resource, lookup, keys)
    const imported = tree.children[0].children[0].children[0]
    expect(imported.selection).toEqual(assembly)
    expect(imported.children[0].selection).toEqual(part)
    expect(imported.children[0].children[0].selection).toEqual({ ...part, nodeId: 'n1' })
    expect(selectableModelObjects(data, resource, lookup, keys)).toEqual([assembly])
    expect(selectableModelObjects(data, resource, lookup)).toEqual([part, { ...part, nodeId: 'n1' }])
  })

  it('persists eye edits without losing child overrides and filters isolation', () => {
    const original = addPrimitive(modelDefaults('asset'), inventory, 'box', 'boxA')
    const hidden = setModelTreeVisibility(original, { kind: 'instance', instanceId: 'primary', visible: true }, false, inventory)
    const childHidden = setModelTreeVisibility(hidden, { kind: 'node', instanceId: 'primary', nodeId: 'n1', visible: true }, false, inventory)
    const shown = setModelTreeVisibility(childHidden, { kind: 'instance', instanceId: 'primary', visible: false }, true, inventory)
    const primitiveHidden = setModelTreeVisibility(shown, { kind: 'primitive', instanceId: '@primitive', nodeId: 'boxA', visible: true }, false, inventory)
    expect(shown.content?.instances.primary.nodes.n1.visible).toBe(false)
    expect(primitiveHidden.modeling?.objects[0].visible).toBe(false)
    expect(original.content?.instances.primary.visible).toBeUndefined()
    validateModel(primitiveHidden)
    const portable = setModelTreeVisibility(primitiveHidden, { kind: 'instance', instanceId: 'primary', visible: true }, false, inventory)
    const scene = emptyScene(), layer = { ...newModelLayer('model', 'asset'), model3d: portable }
    scene.layers = [layer]
    expect(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d?.content?.instances.primary.visible).toBe(false)
    expect(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d?.modeling?.objects[0].visible).toBe(false)
    const isolated = buildModelSceneTree('My Scene', primitiveHidden, resource, lookup, new Set([modelSelectionKey({ instanceId: '@primitive', nodeId: 'boxA' })]))
    expect(isolated.children[0].children.map(item => item.id)).toEqual(['group:box'])
    expect(isolated.children[0].children[0].children[0].name).toBe('Box')
  })

  it('omits absent scene objects and creates only populated type collections', () => {
    const empty = { ...resource, isExplicitEmptyScene: true, inventory: { ...inventory, nodes: [] } }
    const base = modelDefaults('empty')
    expect(buildModelSceneTree('Empty', base, empty, lookup).children[0].children).toEqual([])
    const withBox = addPrimitive(base, empty.inventory, 'box', 'boxA')
    const withPlane = addPrimitive(withBox, empty.inventory, 'plane', 'planeA')
    const groups = buildModelSceneTree('Empty', withPlane, empty, lookup).children[0].children
    expect(groups.map(group => group.id)).toEqual(['group:box', 'group:plane'])
    expect(groups.flatMap(group => group.children.map(item => item.name))).toEqual(['Box', 'Plane'])
  })

  it('shows authored targets as searchable child pivots while preserving source selection identity', () => {
    const base = modelDefaults()
    const camera = cameraFromView('main', { ...base.camera, projection: 'perspective', orthoHeight: 3 }, 'Camera 1')
    const free = { ...camera, id: 'free', name: 'Free camera', aim: 'free' as const }
    const lamp = { kind: 'light' as const, id: 'lamp', name: 'Light', color: '#ffffff', intensity: 1, shadows: false,
      position: camera.position, target: camera.target }
    const model = MODEL_LIGHT_TYPES.reduce((data, type) => addSceneObject(data, withSceneLightType({ ...lamp, id: type, name: type }, type)),
      addSceneObject(addSceneObject(base, camera), free))
    const tree = buildModelSceneTree('Scene', model, undefined, lookup)
    const [cameras, lights] = tree.children[0].children
    const [body, freeCamera] = cameras.children
    const [target] = body.children
    const ownerKey = modelSelectionKey({ instanceId: '@scene', nodeId: camera.id })
    expect(freeCamera.children).toEqual([])
    expect(target).toEqual({ id: 'camera:main:target', name: 'Target', detail: 'Camera 1 Target',
      kind: 'target', pivot: 'target', ownerKey, children: [] })
    expect(body.selection).toEqual({ instanceId: '@scene', nodeId: camera.id })
    expect(lights.children.map(owner => owner.children[0].ownerKey)).toEqual(MODEL_LIGHT_TYPES.map(nodeId => modelSelectionKey({ instanceId: '@scene', nodeId })))

    const byName = searchModelSceneTree(tree, 'Camera 1 Target')!
    expect(byName.children[0].children.map(group => group.id)).toEqual(['group:cameras'])
    expect(byName.children[0].children[0].children).toEqual([body])
    const byTarget = searchModelSceneTree(tree, 'Target')!
    expect(byTarget.children[0].children.map(group => group.children.map(owner => owner.id))).toEqual([['camera:main'], lights.children.map(owner => owner.id)])
    const isolated = buildModelSceneTree('Scene', model, undefined, lookup, new Set([ownerKey]))
    expect(isolated.children[0].children[0].children[0]).toEqual(body)

    const renamed = updateSceneObject(model, camera.id, object => ({ ...object, name: 'Entrance' }))
    const renamedTarget = buildModelSceneTree('Scene', renamed, undefined, lookup).children[0].children[0].children[0].children[0]
    expect(renamedTarget).toMatchObject({ id: target.id, detail: 'Entrance Target', ownerKey })
  })

  it('persists independent hide, freeze and output flags on real objects', () => {
    const base = addPrimitive(modelDefaults('asset'), inventory, 'box', 'boxA')
    const target = { kind: 'primitive' as const, instanceId: '@primitive', nodeId: 'boxA', visible: true }
    const frozen = setModelTreeFlag(base, target, 'frozen', true, inventory)
    const editorOnly = setModelTreeFlag(frozen, target, 'renderable', false, inventory)
    const hidden = setModelTreeFlag(editorOnly, target, 'visible', false, inventory)
    expect(hidden.modeling?.objects[0]).toMatchObject({ frozen: true, renderable: false, visible: false })
    expect(base.modeling?.objects[0].frozen).toBeUndefined()
    validateModel(hidden)
    const scene = emptyScene(); scene.layers = [{ ...newModelLayer('model', 'asset'), model3d: hidden }]
    expect(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d?.modeling?.objects[0]).toMatchObject({ frozen: true, renderable: false, visible: false })
  })
})
