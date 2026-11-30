import { beforeAll, expect, it } from 'vitest'
import { actionRegistry } from '@/lib/ai/ActionRegistry'
import { bootstrapMCPActions } from '../actions'
import { getToolCatalog, validateToolCall } from '../catalog'
import { emptyScene } from '@/lib/defaults'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { makeFaceExtrudeCommand } from '@/lib/editor/geometryAuthoring/Model3DExtrudeActions'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'

beforeAll(() => bootstrapMCPActions())

it('publishes a source-read gated native Extrude tool with exact units', async () => {
  expect((await getToolCatalog()).some(tool => tool.name === 'extrude_model3d_face')).toBe(true)
  await expect(validateToolCall('extrude_model3d_face', { layerId: 'model', objectId: 'shape', faceId: 'f0', distanceMeters: 2 })).rejects.toThrow()
  await expect(validateToolCall('extrude_model3d_face', { layerId: 'model', objectId: 'shape', faceId: 'f0', distanceMeters: 1001,
    expectedRevision: 1, readToken: 'read-token' })).rejects.toThrow()
})

it('uses native command replay and restores the source through Undo/Redo and portable JSON', () => {
  const layer = newModelLayer('model', 'asset')
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  layer.model3d = addPrimitive(layer.model3d!, inventory, 'plane', 'shape')
  const scene = { ...emptyScene(), layers: [layer], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
  const params = { layerId: layer.id, objectId: 'shape', faceId: 'f0', distanceMeters: 2 }
  const command = actionRegistry.get('extrude_model3d_face')!.toCommand!(params, scene)!
  const next = command.execute(scene), output = evaluatePolyObject(next.layers[0].model3d!.modeling!.objects[0])
  expect([output.mesh.vertices.length, output.mesh.edges.length, output.mesh.faces.length]).toEqual([8, 12, 5])
  expect(command.undo(next).layers[0]).toBe(layer)
  expect(command.execute(scene)).toEqual(next)
  const reopened = parseSceneJson(JSON.stringify(next), true)
  expect(evaluatePolyObject(reopened.layers[0].model3d!.modeling!.objects[0]).mesh.faces).toEqual(output.mesh.faces)
  expect(makeFaceExtrudeCommand(scene, layer.id, 'shape', 'f0', 0)).toBeNull()
  expect(() => command.execute({ ...scene, layers: [{ ...layer, opacity: .5 }] })).toThrow('changed')
})
