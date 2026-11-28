import { expect, it } from 'vitest'
import { addPrimitive } from '../poly/primitiveSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { editPolyModifierStack as edit } from './polyStackActions'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { emptyScene } from '../../../defaults'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import '../../../registry/bootstrap'

it.each(['mirror', 'subdivision'] as const)('retains advanced %s through commands, Undo/Redo, portable/draft/clone and explicit bake resolution', type => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape'), object = data.modeling!.objects[0]
  data = { ...data, modeling: { ...data.modeling!, objects: [editPrimitiveUv(object, evaluatePolyObject(object).uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object] } }
  data = editPrimitiveMaterial(data, 'shape', { faceIds: ['f0'] }, { kind: 'new', id: 'pbr_test', name: 'Surface' }).data
  data = edit(data, 'shape', { kind: 'add', type, id: 'mod' })
  const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
  const settings = type === 'mirror' ? { offset: 0, axes: ['x', 'z'], bisect: true, merge: true } : { renderLevels: 2, surface: 'limit' }
  const command = makeModel3DStackCommand(scene, 'model', 'shape', { kind: 'update', id: 'mod', settings })!, next = command.execute(scene)
  expect(command.undo(next)).toEqual(scene); expect(command.execute(scene)).toEqual(next)
  const model = next.layers[0].model3d!, result = evaluatePolyObject(model.modeling!.objects[0], undefined, 'render')
  validateModel(model); expect(result.uv.channels).toHaveLength(2); expect(Object.keys(result.faceSlots).length).toBeGreaterThan(0)
  const opened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(opened, opened.layers[0])
  expect(draft.model(draft.initial).modeling).toEqual(model.modeling)
  expect(evaluatePolyObject(cloneSingleLayer(opened.layers[0]).clonedLayer.model3d!.modeling!.objects[0], undefined, 'render')).toEqual(result)
  const shared = type === 'subdivision' ? edit(model, 'shape', { kind: 'update', id: 'mod', settings: { levels: 2 } }) : model
  const collapsed = edit(shared, 'shape', { kind: 'collapse' }); validateModel(collapsed)
  const baked = evaluatePolyObject(collapsed.modeling!.objects[0])
  expect(baked.mesh).toEqual(result.mesh); expect(baked.uv).toEqual(result.uv); expect(baked.faceSlots).toEqual(result.faceSlots)
})
