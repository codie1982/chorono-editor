import { beforeAll, describe, expect, it } from 'vitest'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { addPrimitive, updatePrimitive } from './primitiveSource'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { editPrimitiveMaterial } from './primitiveMaterialSlots'
import { evaluatePolyObject } from './evaluatePolyObject'
import { appendPolyEdit } from './editPolyActions'
import { assertEditPolySource, type PolyEditRequest } from './editPolySource'
import { makePolyEditCommand } from '../../../editor/geometryAuthoring/Model3DPolyEditActions'
import { emptyScene } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { editPolyModifierStack } from '../stack/polyStackActions'
import { primitiveRenderGeometry } from './PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import { bootstrapMCPActions } from '../../../mcp/actions'
import { actionRegistry } from '../../../ai/ActionRegistry'
import { getCapabilities, getToolCatalog, validateToolCall } from '../../../mcp/catalog'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const inset: PolyEditRequest = { kind: 'inset-face', mode: 'polygon', selectionIds: ['f0'], parameters: { distance: .1 } }
const weld: PolyEditRequest = { kind: 'target-weld', mode: 'vertex', selectionIds: ['v0', 'v1'], parameters: {} }
const stage = (data: ReturnType<typeof source>) => evaluatePolyObject(data.modeling!.objects[0])
function source() {
  let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'plane', 'shape')
  data = updatePrimitive(data, 'shape', object => editPrimitiveUv(object, evaluatePolyObject(object).uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object)
  return editPrimitiveMaterial(data, 'shape', { faceIds: ['f0'] }, { kind: 'new', id: 'pbr_test', name: 'Shared surface' }).data
}
const scene = (data: ReturnType<typeof source>) => ({ ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] })

describe('Q1-D native commands, versioned replay and portable ownership', () => {
  it.each(['inset-face', 'target-weld', 'dissolve-edge'] as const)('roundtrips %s Undo/Redo, source replay, two UV channels/materials, detail, clone, Collapse and finite tangents', kind => {
    let data = source()
    let request: PolyEditRequest = kind === 'target-weld' ? weld : inset
    if (kind === 'dissolve-edge') {
      data = appendPolyEdit(data, 'shape', inset, 'first')
      const mesh = stage(data).mesh, edge = mesh.edges.find(edge => edge.halfEdgeIds.includes('h0'))!
      request = { kind, mode: 'edge', selectionIds: [edge.id], parameters: {} }
    }
    const basis = scene(data), before = JSON.stringify(basis), command = makePolyEditCommand(basis, 'model', 'shape', request, 'edit')!, next = command.execute(basis), result = stage(next.layers[0].model3d!)
    expect(command.undo(next)).toEqual(basis); expect(command.execute(basis)).toEqual(next)
    expect(result.mesh.faces).toHaveLength(kind === 'inset-face' ? 5 : kind === 'dissolve-edge' ? 4 : 1)
    expect(result.uv.channels).toHaveLength(2)
    expect(new Set(Object.values(result.faceSlots)).size).toBe(1)
    const opened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(opened, opened.layers[0]), copy = cloneSingleLayer(opened.layers[0]).clonedLayer
    expect(draft.model(draft.initial).modeling).toEqual(next.layers[0].model3d!.modeling)
    expect(stage(copy.model3d!)).toEqual(result)
    const collapsed = editPolyModifierStack(next.layers[0].model3d!, 'shape', { kind: 'collapse' })
    expect(stage(collapsed)).toEqual(result); validateModel(collapsed)
    const geometry = primitiveRenderGeometry(result.mesh, result.uv, true)
    expect(Array.from(modelBakeFrames(geometry, 0).tangents).every(Number.isFinite)).toBe(true); geometry.dispose()
    expect(JSON.stringify(basis)).toBe(before)
    expect(() => command.execute({ ...basis, layers: [{ ...basis.layers[0] }] })).toThrow('changed')
  })

  it('keeps closed cube manifold in Inset and Target Weld, preserving only valid input topology bindings', () => {
    const box = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape')
    for (const request of [inset, weld]) {
      const result = stage(appendPolyEdit(box, 'shape', request, 'edit')), mesh = result.mesh
      expect(mesh.edges.every(edge => edge.halfEdgeIds.length === 2)).toBe(true)
      expect(mesh.vertices.length - mesh.edges.length + mesh.faces.length).toBe(2)
    }
    const data = appendPolyEdit(source(), 'shape', inset, 'first'), object = data.modeling!.objects[0]
    expect(() => appendPolyEdit(source(), 'shape', weld, 'edit', object)).toThrow('changed')
    expect(makePolyEditCommand(scene(source()), 'model', 'shape', { ...inset, parameters: { distance: 0 } })).toBeNull()
    const sourceRecord = object.editPoly!
    for (const operation of [{ ...sourceRecord.operations[0], kind: 'unknown' }, { ...sourceRecord.operations[0], parameters: { distance: NaN } }, { ...sourceRecord.operations[0], mode: 'vertex' }]) expect(() => assertEditPolySource({ ...sourceRecord, operations: [operation] } as typeof sourceRecord)).toThrow()
  })
})

beforeAll(() => bootstrapMCPActions())
it('exposes Q1-D through the same fresh-read-gated native command and advertises the actual operations', async () => {
  expect((await getToolCatalog()).some(tool => tool.name === 'edit_model3d_poly')).toBe(true)
  const capabilities = await getCapabilities()
  expect('boxed3D' in capabilities && capabilities.boxed3D.modeling.editPoly.operations).toEqual(['extrude-face', 'inset-face', 'target-weld', 'dissolve-edge'])
  await expect(validateToolCall('edit_model3d_poly', { layerId: 'model', objectId: 'shape', edit: inset })).rejects.toThrow()
  const basis = scene(source()), command = actionRegistry.get('edit_model3d_poly')!.toCommand!({ layerId: 'model', objectId: 'shape', edit: inset }, basis)!, next = command.execute(basis)
  expect(stage(next.layers[0].model3d!).mesh.faces).toHaveLength(5); expect(command.undo(next)).toEqual(basis)
})
