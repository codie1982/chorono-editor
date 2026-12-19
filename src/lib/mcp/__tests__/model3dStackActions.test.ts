import { beforeAll, expect, it } from 'vitest'
import { actionRegistry } from '@/lib/ai/ActionRegistry'
import { bootstrapMCPActions } from '../actions'
import { getCapabilities, getToolCatalog, validateToolCall } from '../catalog'
import { emptyScene } from '@/lib/defaults'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'

beforeAll(() => bootstrapMCPActions())

it('advertises native stack types and gates structural edits on a fresh source read', async () => {
  expect((await getToolCatalog()).some(tool => tool.name === 'edit_model3d_modifier_stack')).toBe(true)
  const capabilities = await getCapabilities()
  if (!('boxed3D' in capabilities)) throw new Error('Missing boxed 3D capabilities.')
  expect(capabilities.boxed3D.modeling.modifierStack).toMatchObject({ version: 1, types: ['editPoly', 'select', 'xform', 'mirror', 'subdivision', 'optimize', 'shell', 'bevel', 'array', 'splineExtrude', 'sweep', 'lathe', 'bend', 'pathDeform', 'skin', 'uvwMap'] })
  const focused = await getCapabilities('standard', { toolName: 'edit_model3d_modifier_stack' })
  expect('model3dModifierStack' in focused && focused.model3dModifierStack?.mirror).toMatchObject({ axis: 'x', axes: ['x', 'y', 'z'], keepOriginal: true, weld: 'boundary counterparts only', bisect: true })
  expect('model3dModifierStack' in focused && focused.model3dModifierStack?.subdivision).toMatchObject({ algorithm: 'Catmull-Clark', maxLevels: 4, sharedViewportRenderLevel: false, surfaces: ['cage', 'limit vertices'], nonManifold: 'reject' })
  expect('model3dModifierStack' in focused && focused.model3dModifierStack?.shell).toMatchObject({ units: 'object-local metres', maxCollisionPairs: 2000000 })
  const call = { layerId: 'model', objectId: 'shape', edit: { kind: 'add', type: 'xform', id: 'xf' } }
  await expect(validateToolCall('edit_model3d_modifier_stack', call)).rejects.toThrow()
  await expect(validateToolCall('edit_model3d_modifier_stack', { ...call, expectedRevision: 1, readToken: 'read', edit: { kind: 'toggle', id: 'xf' } })).rejects.toThrow()
})

it('publishes the recovered native Edit Poly operations and validates their options', async () => {
  const capabilities = await getCapabilities()
  if (!('boxed3D' in capabilities)) throw new Error('Missing boxed 3D capabilities.')
  expect(capabilities.boxed3D.modeling.editPoly.operations).toContain('fillet-edges')

  const context = { layerId: 'model', objectId: 'shape', expectedRevision: 1, readToken: 'a'.repeat(64) }
  const connect = { kind: 'connect-edges', mode: 'edge', selectionIds: ['a', 'b'] }
  const fillet = { kind: 'fillet-edges', mode: 'edge', selectionIds: ['a'] }
  await expect(validateToolCall('edit_model3d_poly', { ...context, edit: { ...connect, parameters: {} } })).resolves.toBeDefined()
  await expect(validateToolCall('edit_model3d_poly', { ...context, edit: { ...connect, parameters: { count: 2 } } })).resolves.toBeDefined()
  await expect(validateToolCall('edit_model3d_poly', { ...context, edit: { ...connect, parameters: { count: 9 } } })).rejects.toThrow('Invalid arguments')
  await expect(validateToolCall('edit_model3d_poly', { ...context, edit: { ...fillet, parameters: { radius: .1, segments: 3 } } })).resolves.toBeDefined()
})

it('dispatches the shared stack command and preserves exact Undo/Redo and portable output', () => {
  const layer = newModelLayer('model', 'asset'), inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  layer.model3d = addPrimitive(layer.model3d!, inventory, 'plane', 'shape')
  const scene = { ...emptyScene(), layers: [layer], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
  const action = actionRegistry.get('edit_model3d_modifier_stack')!
  const add = action.toCommand!({ layerId: 'model', objectId: 'shape', edit: { kind: 'add', type: 'xform', id: 'xf' } }, scene)!
  const inserted = add.execute(scene)
  const update = action.toCommand!({ layerId: 'model', objectId: 'shape', edit: { kind: 'update', id: 'xf', settings: { translation: { x: 2, y: 0, z: 0 } } } }, inserted)!
  const next = update.execute(inserted)
  expect(update.undo(next)).toEqual(inserted)
  expect(update.execute(inserted)).toEqual(next)
  const reopened = parseSceneJson(JSON.stringify(next), true)
  expect(evaluatePolyObject(reopened.layers[0].model3d!.modeling!.objects[0]).mesh.vertices.every(vertex => vertex.position.x >= 1.5)).toBe(true)
  const reflect = action.toCommand!({ layerId: 'model', objectId: 'shape', edit: { kind: 'add', type: 'mirror', id: 'mirror' } }, next)!
  const reflected = reflect.execute(next), openedMirror = parseSceneJson(JSON.stringify(reflected), true)
  const mirrorMesh = evaluatePolyObject(openedMirror.layers[0].model3d!.modeling!.objects[0]).mesh
  expect(mirrorMesh.vertices).toHaveLength(8)
  expect(Math.min(...mirrorMesh.vertices.map(vertex => vertex.position.x))).toBe(-4.5)
  expect(reflect.undo(reflected)).toEqual(next)
  const subdivide = action.toCommand!({ layerId: 'model', objectId: 'shape', edit: { kind: 'add', type: 'subdivision', id: 'subdivision' } }, reflected)!
  const refined = subdivide.execute(reflected), openedSubdivision = parseSceneJson(JSON.stringify(refined), true)
  expect(evaluatePolyObject(openedSubdivision.layers[0].model3d!.modeling!.objects[0]).mesh.vertices).toHaveLength(18)
  expect(subdivide.undo(refined)).toEqual(reflected)
  expect(subdivide.execute(reflected)).toEqual(refined)
  const bake = action.toCommand!({ layerId: 'model', objectId: 'shape', edit: { kind: 'collapse' } }, next)!
  const baked = bake.execute(next)
  expect(baked.layers[0].model3d!.modeling!.objects[0].modifierStack).toBeUndefined()
  expect(bake.undo(baked)).toEqual(next)
  expect(() => update.execute({ ...inserted, layers: [{ ...inserted.layers[0] }] })).toThrow('changed')
})
