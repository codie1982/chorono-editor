import { beforeAll, describe, expect, it } from 'vitest'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { addPrimitive, updatePrimitive } from './primitiveSource'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { editPrimitiveMaterial } from './primitiveMaterialSlots'
import { evaluatePolyObject } from './evaluatePolyObject'
import { appendPolyEdit } from './editPolyActions'
import { expandEdgeSelection } from './edgeSelection'
import { meshFaceAreaVector } from './meshTriangulation'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { uvEdgeId } from '../../uv/uvTopology'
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
/** Get two explicitly opposite edges from a fixture's four-corner face. */
function oppositeEdges(mesh: ReturnType<typeof stage>['mesh'], faceId = 'f0'): readonly [string, string] {
  const face = mesh.faces.find(value => value.id === faceId)!
  const edge = (index: number) => mesh.halfEdges.find(half => half.id === face.corners[index].halfEdgeId)!.edgeId
  return [edge(0), edge(2)]
}
const scene = (data: ReturnType<typeof source>) => ({ ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] })

describe('Q1-D native commands, versioned replay and portable ownership', () => {
  it.each(['inset-face', 'target-weld', 'dissolve-edge', 'connect-edges'] as const)('roundtrips %s Undo/Redo, source replay, two UV channels/materials, detail, clone, Collapse and finite tangents', kind => {
    let data = source()
    let request: PolyEditRequest = kind === 'target-weld' ? weld : inset
    if (kind === 'connect-edges') request = { kind, mode: 'edge', selectionIds: oppositeEdges(stage(data).mesh), parameters: {} }
    if (kind === 'dissolve-edge') {
      data = appendPolyEdit(data, 'shape', inset, 'first')
      const mesh = stage(data).mesh, edge = mesh.edges.find(edge => edge.halfEdgeIds.includes('h0'))!
      request = { kind, mode: 'edge', selectionIds: [edge.id], parameters: {} }
    }
    const basis = scene(data), before = JSON.stringify(basis), command = makePolyEditCommand(basis, 'model', 'shape', request, 'edit')!, next = command.execute(basis), result = stage(next.layers[0].model3d!)
    expect(command.undo(next)).toEqual(basis); expect(command.execute(basis)).toEqual(next)
    expect(result.mesh.faces).toHaveLength(kind === 'inset-face' ? 5 : kind === 'dissolve-edge' ? 4 : kind === 'connect-edges' ? 2 : 1)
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

  it('splits opposing cube edges once across both incident faces and remaps seam segments', () => {
    let box = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape')
    const initial = stage(box), ids = oppositeEdges(initial.mesh)
    const seam = initial.mesh.edges.find(edge => edge.id === ids[0])!
    box = updatePrimitive(box, 'shape', object => ({ ...object, uv: { ...initial.uv, channels: initial.uv.channels.map(channel => ({
      ...channel, seams: [uvEdgeId(...seam.vertices)], cuts: [uvEdgeId(...seam.vertices)],
    })) } }))
    const request: PolyEditRequest = { kind: 'connect-edges', mode: 'edge', selectionIds: ids, parameters: {} }
    const result = stage(appendPolyEdit(box, 'shape', request, 'connect')), { mesh } = result
    expect([mesh.vertices.length, mesh.edges.length, mesh.faces.length]).toEqual([10, 15, 7])
    expect(mesh.edges.every(edge => edge.halfEdgeIds.length === 2)).toBe(true)
    const beforeVertices = new Set(initial.mesh.vertices.map(vertex => vertex.id))
    const link = mesh.edges.find(edge => edge.vertices.every(vertex => !beforeVertices.has(vertex)))!
    const [a, b] = link.vertices.map(id => mesh.vertices.find(vertex => vertex.id === id)!.position)
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeCloseTo(1)
    const midpoint = link.vertices.find(id => seam.vertices.every(vertex => mesh.edges.some(edge => edge.vertices.includes(id) && edge.vertices.includes(vertex))))!
    expect(new Set(result.uv.channels[0].seams)).toEqual(new Set(seam.vertices.map(vertex => uvEdgeId(vertex, midpoint))))
    expect(result.uv.channels[0].cuts).toEqual(result.uv.channels[0].seams)
    const adjacent = initial.mesh.halfEdges.find(half => half.id === initial.mesh.faces[0].corners[1].halfEdgeId)!.edgeId
    expect(() => appendPolyEdit(box, 'shape', { ...request, selectionIds: [ids[0], adjacent] }, 'adjacent')).toThrow('opposite')
  })

  it('connects all four cube ring edges with shared midpoints, two UV channels, slots and portable replay', () => {
    let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape')
    data = updatePrimitive(data, 'shape', object => editPrimitiveUv(object, evaluatePolyObject(object).uv,
      { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object)
    const mesh = stage(data).mesh, positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
    const vertical = mesh.edges.filter(edge => edge.vertices.every(id => Math.abs(positions.get(id)!.y) === .5)
      && positions.get(edge.vertices[0])!.y !== positions.get(edge.vertices[1])!.y)
    const ids = expandEdgeSelection(mesh, [vertical[0].id], 'ring')
    expect(new Set(ids)).toEqual(new Set(vertical.map(edge => edge.id)))
    expect(ids).toHaveLength(4)
    const side = mesh.halfEdges.find(half => half.id === vertical[0].halfEdgeIds[0])!.faceId
    data = editPrimitiveMaterial(data, 'shape', { faceIds: [side] }, { kind: 'new', id: 'pbr_ring', name: 'Ring surface' }).data
    const seam = uvEdgeId(...vertical[0].vertices), input = stage(data)
    data = updatePrimitive(data, 'shape', object => ({ ...object, uv: { ...input.uv,
      channels: input.uv.channels.map(channel => ({ ...channel, seams: [seam], cuts: [seam] })),
    } }))
    const basis = scene(data), request: PolyEditRequest = { kind: 'connect-edges', mode: 'edge', selectionIds: ids, parameters: {} }
    const command = makePolyEditCommand(basis, 'model', 'shape', request, 'ring')!, next = command.execute(basis)
    const result = stage(next.layers[0].model3d!)
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([12, 20, 10])
    expect(result.mesh.edges.every(edge => edge.halfEdgeIds.length === 2)).toBe(true)
    const newVertices = result.mesh.vertices.filter(vertex => !positions.has(vertex.id))
    expect(newVertices.map(vertex => vertex.position.y)).toEqual([0, 0, 0, 0])
    const newIds = new Set(newVertices.map(vertex => vertex.id))
    const ring = result.mesh.edges.filter(edge => edge.vertices.every(id => newIds.has(id)))
    expect(ring).toHaveLength(4)
    expect(newVertices.map(({ id }) => ring.filter(edge => edge.vertices.includes(id)).length)).toEqual([2, 2, 2, 2])
    const midpoint = newVertices.find(vertex => vertical[0].vertices.every(id =>
      result.mesh.edges.some(edge => edge.vertices.includes(id) && edge.vertices.includes(vertex.id))))!
    const segments = vertical[0].vertices.map(id => uvEdgeId(id, midpoint.id)).sort()
    expect(result.uv.channels).toHaveLength(2)
    for (const channel of result.uv.channels) {
      expect([...(channel.seams ?? [])].sort()).toEqual(segments)
      expect([...(channel.cuts ?? [])].sort()).toEqual(segments)
    }
    expect(Object.keys(result.faceSlots)).toHaveLength(2)
    expect(new Set(Object.values(result.faceSlots))).toEqual(new Set([input.faceSlots[side]]))
    assertPrimitiveUvSource(result.uv, result.mesh)
    expect(command.undo(next)).toEqual(basis)
    expect(command.execute(basis)).toEqual(next)
    const opened = parseSceneJson(JSON.stringify(next), true)
    expect(stage(opened.layers[0].model3d!)).toEqual(result)
    expect(stage(appendPolyEdit(data, 'shape', { ...request, selectionIds: [...ids].reverse() }, 'ring'))).toEqual(result)
    expect(() => appendPolyEdit(data, 'shape', { ...request, selectionIds: mesh.edges.map(edge => edge.id) }, 'crossing')).toThrow('crossing')
  })

  it('connects the three edges of an open quad strip without duplicate vertices or changing its area', () => {
    const data = source(), original = stage(data).mesh, previousVertices = new Set(original.vertices.map(vertex => vertex.id))
    const strip = appendPolyEdit(data, 'shape', { kind: 'connect-edges', mode: 'edge', selectionIds: oppositeEdges(original), parameters: {} }, 'strip')
    const mesh = stage(strip).mesh
    const center = mesh.edges.find(edge => edge.vertices.every(id => !previousVertices.has(id)))!
    const selectionIds = expandEdgeSelection(mesh, [center.id], 'ring')
    expect(selectionIds).toHaveLength(3)
    const result = stage(appendPolyEdit(strip, 'shape', { kind: 'connect-edges', mode: 'edge', selectionIds, parameters: {} }, 'cross_strip'))
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([9, 12, 4])
    expect(result.mesh.edges.filter(edge => edge.halfEdgeIds.length === 1)).toHaveLength(8)
    const positions = new Map(result.mesh.vertices.map(vertex => [vertex.id, vertex.position]))
    for (const face of result.mesh.faces) {
      const area = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!))
      expect(Math.hypot(area.x, area.y, area.z) / 2).toBeCloseTo(.25)
    }
    assertPrimitiveUvSource(result.uv, result.mesh)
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
  expect('boxed3D' in capabilities && capabilities.boxed3D.modeling.editPoly.operations).toEqual(['extrude-face', 'inset-face', 'target-weld', 'dissolve-edge', 'connect-edges', 'chamfer-edges', 'fillet-edges', 'extrude-boundary', 'bevel-face', 'cap-border', 'bridge'])
  await expect(validateToolCall('edit_model3d_poly', { layerId: 'model', objectId: 'shape', edit: inset })).rejects.toThrow()
  const basis = scene(source()), command = actionRegistry.get('edit_model3d_poly')!.toCommand!({ layerId: 'model', objectId: 'shape', edit: inset }, basis)!, next = command.execute(basis)
  expect(stage(next.layers[0].model3d!).mesh.faces).toHaveLength(5); expect(command.undo(next)).toEqual(basis)
  const edit: PolyEditRequest = { kind: 'connect-edges', mode: 'edge', selectionIds: oppositeEdges(stage(basis.layers[0].model3d!).mesh), parameters: {} }
  const connect = actionRegistry.get('edit_model3d_poly')!.toCommand!({ layerId: 'model', objectId: 'shape', edit }, basis)!
  expect(stage(connect.execute(basis).layers[0].model3d!).mesh.faces).toHaveLength(2)
  const box = scene(addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape'))
  const mesh = stage(box.layers[0].model3d!).mesh
  const ring = { ...edit, selectionIds: expandEdgeSelection(mesh, [mesh.edges[0].id], 'ring') }
  expect(ring.selectionIds).toHaveLength(4)
  const ringCommand = actionRegistry.get('edit_model3d_poly')!.toCommand!({ layerId: 'model', objectId: 'shape', edit: ring }, box)!
  expect(stage(ringCommand.execute(box).layers[0].model3d!).mesh.faces).toHaveLength(10)
})
