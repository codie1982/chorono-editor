import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { actionRegistry } from '../../../ai/ActionRegistry'
import { emptyScene } from '../../../defaults'
import { makePolyEditCommand } from '../../../editor/geometryAuthoring/Model3DPolyEditActions'
import { makeModel3DMeshTransferCommand } from '../../../editor/geometryAuthoring/Model3DMeshTransferActions'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { bootstrapMCPActions } from '../../../mcp/actions'
import { getToolCatalog, validateToolCall } from '../../../mcp/catalog'
import '../../../registry/bootstrap'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import type { Model3DData } from '../../types'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { attachMeshObject } from '../object-tools/transferMeshElements'
import { modelPlacementMatrix } from '../object-tools/modelPlacementMatrix'
import { evaluatePolyObject } from './evaluatePolyObject'
import { appendPolyEdit } from './editPolyActions'
import type { PolyEditRequest } from './editPolySource'
import { meshBorderEdges, meshElements, type MeshSnapshot } from './meshSnapshot'
import { primitiveSlotSurface } from './primitiveMaterialSlots'
import { addPrimitive, updatePrimitive, type PrimitiveKind, type PrimitiveObject } from './primitiveSource'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const fixture = (kind: PrimitiveKind) => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, kind, 'target')
const object = (data: Model3DData) => data.modeling!.objects[0]
const stage = (data: Model3DData) => evaluatePolyObject(object(data))
const scene = (data: Model3DData) => ({
  ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }],
  assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }],
})
const stats = (mesh: MeshSnapshot) => [mesh.vertices.length, mesh.edges.length, mesh.faces.length, meshBorderEdges(mesh).length]
const position = (mesh: MeshSnapshot, id: string) => mesh.vertices.find(vertex => vertex.id === id)!.position
const boundaryIds = (mesh: MeshSnapshot) => meshBorderEdges(mesh).map(edge => edge.id)

/** Run the same command as the Inspector and verify its portable replay and Undo. */
function edited(data: Model3DData, request: PolyEditRequest, operation = 'tested') {
  const input = scene(data), command = makePolyEditCommand(input, 'model', 'target', request, operation)!
  const next = command.execute(input), portable = parseSceneJson(JSON.stringify(next), true)
  const result = next.layers[0].model3d!, output = stage(result)
  expect(JSON.stringify(stage(portable.layers[0].model3d!))).toBe(JSON.stringify(output))
  expect(command.undo(next)).toEqual(input)
  expect(command.execute(input)).toEqual(next)
  assertPrimitiveUvSource(output.uv, output.mesh)
  validateModel(result)
  return result
}

it('Chamfer cuts one sharp unit box edge at the two analytic inset planes', () => {
  const input = fixture('box'), initial = stage(input).mesh
  const edge = initial.edges.find(edge => edge.vertices.every(id => position(initial, id).x === .5 && position(initial, id).z === .5))!
  const request: PolyEditRequest = { kind: 'chamfer-edges', mode: 'edge', selectionIds: [edge.id], parameters: { width: .1 } }
  const result = stage(edited(input, request)).mesh
  expect(stats(result)).toEqual([10, 15, 7, 0])
  const inserted = result.vertices.filter(vertex => !initial.vertices.some(old => old.id === vertex.id))
  expect(inserted).toHaveLength(4)
  for (const { position: p } of inserted) expect(p.x + p.z).toBeCloseTo(.9, 10)
  expect(() => appendPolyEdit(input, 'target', { ...request, parameters: { width: 1 } }, 'too_wide')).toThrow('neighbouring')
  const touchingEdge = initial.edges.find(other => other.id !== edge.id && other.vertices.includes(edge.vertices[0]))!
  expect(() => appendPolyEdit(input, 'target', { ...request, selectionIds: [edge.id, touchingEdge.id] }, 'touching')).toThrow('disjoint')
})

it('Fillet preserves a closed box and places its three-segment profile on the requested circle', () => {
  const input = fixture('box'), initial = stage(input).mesh
  const edge = initial.edges.find(edge => edge.vertices.every(id => position(initial, id).x === .5 && position(initial, id).z === .5))!
  const request = { kind: 'fillet-edges', mode: 'edge', selectionIds: [edge.id], parameters: { radius: .1, segments: 3 } } as const
  const result = stage(edited(input, request)).mesh
  expect(stats(result)).toEqual([14, 21, 9, 0])
  const inserted = result.vertices.filter(vertex => !initial.vertices.some(old => old.id === vertex.id))
  expect(inserted).toHaveLength(8)
  inserted.forEach(({ position: p }) => expect(Math.hypot(p.x - .4, p.z - .4)).toBeCloseTo(.1, 9))
  expect(() => appendPolyEdit(input, 'target', { ...request, parameters: { radius: 2, segments: 3 } }, 'too_wide')).toThrow('neighbouring')
})

it('Connect creates two evenly spaced cuts on every face of a closed unit-box edge ring', () => {
  let input = fixture('box')
  input = updatePrimitive(input, 'target', item => editPrimitiveUv(item, evaluatePolyObject(item).uv,
    { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object)
  const mesh = stage(input).mesh
  const ring = mesh.edges.filter(edge => Math.abs(position(mesh, edge.vertices[0]).x - position(mesh, edge.vertices[1]).x) === 1)
  const result = stage(edited(input, { kind: 'connect-edges', mode: 'edge', selectionIds: ring.map(edge => edge.id), parameters: { count: 2 } }))
  expect(stats(result.mesh)).toEqual([16, 28, 14, 0])
  expect(result.uv.channels).toHaveLength(2)
  const added = result.mesh.vertices.filter(vertex => !mesh.vertices.some(old => old.id === vertex.id))
  expect(added).toHaveLength(8)
  added.forEach(({ position: p }) => expect(Math.abs(p.x)).toBeCloseTo(1 / 6, 10))
})

it('extrudes one edge or a full border and caps the resulting open tube', () => {
  const input = fixture('plane'), edges = boundaryIds(stage(input).mesh)
  const edge = { kind: 'extrude-boundary', mode: 'edge', selectionIds: edges.slice(0, 1), parameters: { distance: .5, direction: 'y' } } as const
  const strip = stage(edited(input, edge, 'edge_strip'))
  expect(stats(strip.mesh)).toEqual([6, 7, 2, 6])
  expect(strip.mesh.vertices.filter(vertex => vertex.position.y === .5)).toHaveLength(2)
  const tube = edited(input, { ...edge, mode: 'border', selectionIds: edges }, 'tube')
  expect(stats(stage(tube).mesh)).toEqual([8, 12, 5, 4])
  const capped = edited(tube, { kind: 'cap-border', mode: 'border', selectionIds: boundaryIds(stage(tube).mesh), parameters: {} }, 'cap')
  expect(stats(stage(capped).mesh)).toEqual([8, 12, 6, 0])
  const planeMesh = stage(input).mesh
  const oppositeEdges = [0, 2].map(i => planeMesh.halfEdges.find(half => half.id === planeMesh.faces[0].corners[i].halfEdgeId)!.edgeId)
  expect(() => appendPolyEdit(input, 'target', { ...edge, selectionIds: oppositeEdges }, 'not_chain')).toThrow('chain')
})

it('Face Bevel raises its retained cap by 0.5 m and reduces its width to 0.8 m', () => {
  let input = fixture('plane')
  input = updatePrimitive(input, 'target', item => editPrimitiveUv(item, evaluatePolyObject(item).uv,
    { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object)
  const id = stage(input).mesh.faces[0].id, request = {
    kind: 'bevel-face', mode: 'polygon', selectionIds: [id], parameters: { distance: .5, inset: .1 },
  } as const
  const result = stage(edited(input, request))
  expect(stats(result.mesh)).toEqual([8, 12, 5, 4])
  expect(result.uv.channels).toHaveLength(2)
  const points = result.mesh.faces.find(face => face.id === id)!.corners.map(corner => position(result.mesh, corner.vertexId))
  expect(points.every(point => Math.abs(point.y - .5) < 1e-10)).toBe(true)
  expect(Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x))).toBeCloseTo(.8, 10)
  const scaled = stage(edited(input, { ...request, parameters: { distance: .5, inset: 0, capScale: .75 } }, 'scaled'))
  const cap = scaled.mesh.faces.find(face => face.id === id)!.corners.map(corner => position(scaled.mesh, corner.vertexId))
  expect(cap.every(point => Math.abs(point.y - .5) < 1e-10)).toBe(true)
  expect(Math.max(...cap.map(point => point.x)) - Math.min(...cap.map(point => point.x))).toBeCloseTo(.75, 10)
  expect(() => appendPolyEdit(input, 'target', { ...request, parameters: { distance: .5, inset: 1 } }, 'too_far')).toThrow()
})

/** Add a separated second primitive with configurable TRS for bridge fixtures. */
function pair(kind: PrimitiveKind, adjust: (source: PrimitiveObject) => PrimitiveObject) {
  return updatePrimitive(addPrimitive(fixture(kind), inventory, kind, 'source'), 'source', adjust)
}

it('bridges two open edges, two matching open borders and two interior faces', () => {
  const acrossX = (source: PrimitiveObject) => ({ ...source, position: { x: 3, y: 0, z: 0 } })
  const separatedPlanes = attachMeshObject(pair('plane', acrossX), 'target', 'source', 'planes')
  const planes = stage(separatedPlanes).mesh
  const ids = planes.edges.filter(edge => [.5, 2.5].some(x => edge.vertices.every(id => position(planes, id).x === x))).map(edge => edge.id)
  const joinedEdges = edited(separatedPlanes, { kind: 'bridge', mode: 'edge', selectionIds: ids, parameters: { twist: 0 } }, 'edge_bridge')
  expect(stats(stage(joinedEdges).mesh)).toEqual([8, 10, 3, 8])
  expect(meshElements(stage(joinedEdges).mesh)).toHaveLength(1)

  const rings = attachMeshObject(pair('plane', source => ({ ...source, position: { x: 0, y: -2, z: 0 },
    rotation: { x: 180, y: 0, z: 0 } })), 'target', 'source', 'rings')
  const joinedRings = edited(rings, { kind: 'bridge', mode: 'border', selectionIds: boundaryIds(stage(rings).mesh),
    parameters: { twist: 0 } }, 'border_bridge')
  expect(stats(stage(joinedRings).mesh)).toEqual([8, 12, 6, 0])

  const boxes = attachMeshObject(pair('box', acrossX), 'target', 'source', 'boxes'), mesh = stage(boxes).mesh
  const faces = mesh.faces.filter(face => [.5, 2.5].some(x => face.corners.every(corner => position(mesh, corner.vertexId).x === x)))
  const joinedFaces = edited(boxes, { kind: 'bridge', mode: 'polygon', selectionIds: faces.map(face => face.id),
    parameters: { twist: 0 } }, 'face_bridge')
  expect(stats(stage(joinedFaces).mesh)).toEqual([16, 28, 14, 0])
  expect(meshElements(stage(joinedFaces).mesh)).toHaveLength(1)
  expect(() => appendPolyEdit(rings, 'target', { kind: 'bridge', mode: 'border', selectionIds: boundaryIds(stage(rings).mesh).slice(0, -1),
    parameters: { twist: 0 } }, 'incomplete')).toThrow()
})

it('attaches and detaches native islands in one Undo each with evaluated transforms, material and UV channels intact', () => {
  const source = pair('box', item => ({ ...item, color: '#aa3322', scale: 1.5, rotation: { x: 0, y: 45, z: 0 },
    position: { x: 3, y: 2, z: 0 } }))
  const input = updatePrimitive(source, 'target', item => {
    const result = editPrimitiveUv(item, evaluatePolyObject(item).uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' })
    return { ...result.object, position: { x: -1, y: 0, z: 2 }, scale: 2, rotation: { x: 0, y: 90, z: 0 } }
  })
  const initial = scene(input), create = makeModel3DMeshTransferCommand(initial, 'model', 'target', { kind: 'attach-object', sourceId: 'source' }, 'attach')!
  const attached = create.execute(initial), data = attached.layers[0].model3d!, merged = stage(data)
  expect(create.undo(attached)).toEqual(initial)
  expect(data.modeling!.objects).toHaveLength(1)
  expect(meshElements(merged.mesh)).toHaveLength(2)
  expect(merged.uv.channels).toHaveLength(2)
  const copied = input.modeling!.objects[1], matrix = modelPlacementMatrix(copied)
  const world = (p: { x: number; y: number; z: number }, owner: PrimitiveObject) => new Vector3(p.x, p.y, p.z).applyMatrix4(modelPlacementMatrix(owner))
  const from = evaluatePolyObject(copied).mesh.vertices.map(({ position: p }) => new Vector3(p.x, p.y, p.z).applyMatrix4(matrix))
  const attachedVertices = merged.mesh.vertices.slice(8)
  expect(attachedVertices.every(({ position: p }) => from.some(q => q.distanceTo(world(p, object(data))) < 1e-9))).toBe(true)
  const island = meshElements(merged.mesh).find(island => island.some(id => !!merged.faceSlots[id]))!
  expect(primitiveSlotSurface(data.modeling!, object(data), merged.faceSlots[island[0]]).color).toBe('#aa3322')

  const detach = makeModel3DMeshTransferCommand(attached, 'model', 'target', { kind: 'detach-element', faceIds: [island[0]] }, 'piece')!
  const result = detach.execute(attached), reopened = parseSceneJson(JSON.stringify(result), true), pieces = reopened.layers[0].model3d!.modeling!.objects
  expect(detach.undo(result)).toEqual(attached)
  expect(detach.execute(attached)).toEqual(result)
  expect(pieces.map(piece => evaluatePolyObject(piece).mesh.faces.length)).toEqual([6, 6])
  expect(pieces[1].id).toBe('piece')
  expect(pieces[1].position).toEqual(pieces[0].position)
  expect(evaluatePolyObject(pieces[1]).uv.channels).toHaveLength(2)
  expect(pieces[1].faceSlots).toEqual(merged.faceSlots)
  expect(() => makeModel3DMeshTransferCommand(attached, 'model', 'target',
    { kind: 'detach-element', faceIds: merged.mesh.faces.map(face => face.id) }, 'all')).toThrow('remaining')
  expect(() => attachMeshObject(updatePrimitive(input, 'source', item => ({ ...item, frozen: true })), 'target', 'source', 'locked')).toThrow('unlocked')
})

it('publishes component and transfer actions through the scene-read gate', async () => {
  bootstrapMCPActions()
  const tools = await getToolCatalog()
  expect(tools.some(tool => tool.name === 'transfer_model3d_mesh')).toBe(true)
  const args = { layerId: 'model', objectId: 'target', edit: { kind: 'attach-object', sourceId: 'source' } }
  await expect(validateToolCall('transfer_model3d_mesh', args)).rejects.toThrow()
  const access = { expectedRevision: 0, readToken: 'a'.repeat(64) }
  await expect(validateToolCall('transfer_model3d_mesh', { ...args, ...access })).resolves.toMatchObject({ name: 'transfer_model3d_mesh' })
  await expect(validateToolCall('edit_model3d_poly', { ...access, layerId: 'model', objectId: 'target',
    edit: { kind: 'bridge', mode: 'border', selectionIds: ['e0', 'e1', 'e2', 'e3', 'e4', 'e5'], parameters: { twist: 1 } },
  })).resolves.toMatchObject({ name: 'edit_model3d_poly' })
  await expect(validateToolCall('edit_model3d_poly', { ...access, layerId: 'model', objectId: 'target',
    edit: { kind: 'bridge', mode: 'edge', selectionIds: ['e0', 'e1'], parameters: { twist: 1 } },
  })).rejects.toThrow('Invalid arguments')
  for (const edit of [
    { kind: 'connect-edges', mode: 'edge', selectionIds: ['e0', 'e1'], parameters: { count: 2 } },
    { kind: 'fillet-edges', mode: 'edge', selectionIds: ['e0'], parameters: { radius: .1, segments: 3 } },
    { kind: 'bevel-face', mode: 'polygon', selectionIds: ['f0'], parameters: { distance: .5, inset: 0, capScale: .75 } },
  ]) await expect(validateToolCall('edit_model3d_poly', { ...access, layerId: 'model', objectId: 'target', edit }))
    .resolves.toMatchObject({ name: 'edit_model3d_poly' })
  const input = scene(pair('plane', item => ({ ...item, position: { ...item.position, x: 3 } })))
  expect(actionRegistry.get('transfer_model3d_mesh')!.toCommand!(args, input)!.execute(input).layers[0].model3d!.modeling!.objects).toHaveLength(1)
})
