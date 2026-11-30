import { describe, expect, it } from 'vitest'
import { emptyScene } from '../../../defaults'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { addPrimitive, updatePrimitive } from './primitiveSource'
import { evaluatePolyObject } from './evaluatePolyObject'
import { appendFaceExtrude } from './editPolyActions'
import { meshBorderEdges } from './meshSnapshot'
import { topologyFingerprint } from '../stack/contracts'
import { PrimitiveScene } from './PrimitiveScene'
import { editPrimitiveMaterial } from './primitiveMaterialSlots'
import { editPrimitiveUv, primitiveUvSource } from '../../uv/primitiveUvChannels'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft, modelClipCommand } from '../../../editor/detail/ModelClipDraft'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { convertPrimitiveToEditable } from './convertEditableMesh'
import { meshConnectivity } from './meshConnectivity'
import { meshUvSource } from '../../uv/meshUvSource'
import { extrudeFace } from './extrudeFace'
import type { Model3DData } from '../../types'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
function source(kind: 'plane' | 'box' = 'plane') { return addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, kind, 'shape') }
function surface(data: Model3DData) { return evaluatePolyObject(data.modeling!.objects[0]) }

describe('Q1-C single-face Extrude', () => {
  it.each([2, -2])('extrudes a unit XZ Plane by %s local metres with an open lower border', distance => {
    const data = source(), before = JSON.stringify(data), result = appendFaceExtrude(data, 'shape', 'f0', distance, 'extrudeA')
    const { mesh, uv } = surface(result)
    expect([mesh.vertices.length, mesh.edges.length, mesh.faces.length]).toEqual([8, 12, 5])
    expect(meshBorderEdges(mesh)).toHaveLength(4)
    const top = mesh.faces.find(face => face.id === 'f0')!
    expect(top.corners.map(corner => mesh.vertices.find(vertex => vertex.id === corner.vertexId)!.position.y)).toEqual([distance, distance, distance, distance])
    expect(result.modeling!.objects[0].geometry).toEqual(data.modeling!.objects[0].geometry)
    expect(result.modeling!.objects[0].editableMesh).toBeUndefined()
    expect(result.modeling!.objects[0].editPoly?.operations[0]).toMatchObject({ mode: 'polygon', selectionIds: ['f0'], parameters: { distance } })
    const channel = uv.channels[0]
    const side = mesh.faces.find(face => face.id !== 'f0')!
    expect(side.corners.map(corner => channel.points[channel.corners[corner.halfEdgeId]])).toEqual([[0, 0], [.25, 0], [.25, 1], [0, 1]])
    expect(JSON.stringify(data)).toBe(before)
    validateModel(result)
  })

  it('keeps a closed Box manifold and rejects negative overlapping walls', () => {
    const data = source('box'), next = appendFaceExtrude(data, 'shape', 'f4', 2, 'top')
    const mesh = surface(next).mesh
    expect([mesh.vertices.length, mesh.edges.length, mesh.faces.length]).toEqual([12, 20, 10])
    expect(meshBorderEdges(mesh)).toHaveLength(0)
    expect(() => appendFaceExtrude(data, 'shape', 'f4', -.2, 'overlap')).toThrow('SELF_INTERSECTION')
    expect(() => appendFaceExtrude(data, 'shape', 'f4', -2, 'through')).toThrow('SELF_INTERSECTION')
  })

  it('creates no source upgrade or stage for zero/tiny amounts and rejects bad targets and stale input', () => {
    const data = source()
    expect(appendFaceExtrude(data, 'shape', 'f0', 0, 'zero')).toBe(data)
    expect(appendFaceExtrude(data, 'shape', 'f0', 1e-12, 'tiny')).toBe(data)
    expect(() => appendFaceExtrude(data, 'shape', 'missing', 1, 'missing')).toThrow('Needs Rebind')
    expect(() => appendFaceExtrude(data, 'shape', 'f0', NaN, 'invalid')).toThrow('finite')
    const changed = updatePrimitive(data, 'shape', object => ({ ...object, position: { x: 1, y: 0, z: 0 } }))
    expect(() => appendFaceExtrude(changed, 'shape', 'f0', 1, 'stale', data.modeling!.objects[0])).toThrow('changed')
    expect(data.version).toBe(4)
  })

  it('rejects concave and nonplanar faces before changing topology', () => {
    const points = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]
    const vertices = points.map(([x, y], i) => ({ id: `v${i}`, position: { x, y, z: 0 } }))
    const corners = vertices.map((vertex, i) => ({ vertexId: vertex.id, halfEdgeId: `h${i}`,
      uv: [0, 0] as const, normal: { x: 0, y: 0, z: 1 } }))
    const mesh = meshConnectivity(vertices, [{ id: 'f0', outerHalfEdgeId: 'h0', corners }])
    const input = { mesh, uv: meshUvSource(mesh), faceSlots: {} }, before = JSON.stringify(input)
    expect(() => extrudeFace(input, 'f0', 1, 'concave')).toThrow('convex')
    const nonplanar = { ...mesh, vertices: mesh.vertices.map((vertex, i) => i ? vertex : { ...vertex, position: { ...vertex.position, z: .5 } }) }
    expect(() => extrudeFace({ ...input, mesh: nonplanar }, 'f0', 1, 'nonplanar')).toThrow('nonplanar')
    expect(JSON.stringify(input)).toBe(before)
  })

  it('preserves two corner UV channels, pins and material slots, including later stage edits', () => {
    let data = source()
    data = editPrimitiveMaterial(data, 'shape', { faceIds: ['f0'] }, { kind: 'new', id: 'pbr_top', name: 'Cap material' }).data
    const object = data.modeling!.objects[0], base = surface(data)
    const duplicate = editPrimitiveUv(object, primitiveUvSource(object, base.mesh), { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' })
    const pinned = editPrimitiveUv(duplicate.object, primitiveUvSource(duplicate.object, base.mesh), {
      kind: 'pins', channelId: 'uv_second', values: { h0: { uv: [0, 1], weight: 2 } } })
    data = updatePrimitive(data, 'shape', () => pinned.object)
    data = appendFaceExtrude(data, 'shape', 'f0', 2, 'first')
    const evaluated = surface(data), original = surface({ ...data, modeling: { ...data.modeling!, objects: [{ ...data.modeling!.objects[0], editPoly: undefined }] } })
    for (const channel of evaluated.uv.channels) for (const corner of evaluated.mesh.faces[0].corners) {
      const old = original.uv.channels.find(value => value.id === channel.id)!
      expect(channel.points[channel.corners[corner.halfEdgeId]]).toEqual(old.points[old.corners[corner.halfEdgeId]])
    }
    expect(new Set(Object.values(evaluated.faceSlots))).toEqual(new Set(['slot_1']))
    const current = data.modeling!.objects[0], channel = evaluated.uv.channels[1], corner = evaluated.mesh.faces[1].corners[0]
    const edited = editPrimitiveUv(current, evaluated.uv, { kind: 'point', channelId: channel.id, pointId: channel.corners[corner.halfEdgeId], uv: [3, 4] })
    data = updatePrimitive(data, 'shape', () => edited.object)
    data = editPrimitiveMaterial(data, 'shape', { faceIds: [evaluated.mesh.faces[1].id] }, { kind: 'surface' }).data
    data = appendFaceExtrude(data, 'shape', 'f0', 1, 'second')
    validateModel(data)
    const final = surface(data)
    expect(final.uv.channels[1].pins).toEqual({ h0: { uv: [0, 1], weight: 2 } })
    expect(final.uv.channels[1].points[channel.corners[corner.halfEdgeId]]).toEqual([3, 4])
    expect(final.faceSlots[evaluated.mesh.faces[1].id]).toBeUndefined()
  })

  it('replays after upstream sizing, detects changed topology and retains source on failure', () => {
    const data = appendFaceExtrude(source(), 'shape', 'f0', 2, 'first')
    const resized = updatePrimitive(data, 'shape', object => ({ ...object, geometry: { kind: 'plane', width: 3, depth: 2 } }))
    expect(surface(resized).mesh.vertices.filter(vertex => vertex.position.y === 2).map(vertex => Math.abs(vertex.position.x))).toEqual([1.5, 1.5, 1.5, 1.5])
    const invalid = updatePrimitive(data, 'shape', object => ({ ...object, geometry: { kind: 'box', width: 1, height: 1, depth: 1 } }))
    expect(() => validateModel(invalid)).toThrow('Needs Rebind')
    expect(data.modeling!.objects[0].geometry.kind).toBe('plane')
    const converted = convertPrimitiveToEditable(data, 'shape', topologyFingerprint(surface(data).mesh))
    expect(surface(converted).mesh).toEqual(surface(data).mesh)
  })

  it('keeps IDs and evaluated pixels buffers through draft Undo/Redo, portable save/open and clone', () => {
    const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: source() }],
      assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const draft = new ModelClipDraft(scene, scene.layers[0]); draft.registerInventory('asset', inventory)
    const command = modelClipCommand(draft, 'Extrude face', value => ({ ...value, layers: [{ ...value.layers[0], model3d: appendFaceExtrude(value.layers[0].model3d!, 'shape', 'f0', 2, 'first') }] }))
    const next = command.execute(draft.initial), saved = draft.model(next)
    expect(command.undo(next)).toEqual(draft.initial)
    const redone = command.execute(draft.initial)
    expect(draft.model(redone)).toEqual(saved)
    const reopened = parseSceneJson(JSON.stringify({ ...scene, layers: [{ ...scene.layers[0], model3d: saved }] }), true)
    const reopenedDraft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(reopenedDraft.model(reopenedDraft.initial)).toEqual(saved)
    const copy = cloneSingleLayer(reopened.layers[0]).clonedLayer
    expect(topologyFingerprint(surface(copy.model3d!).mesh)).toBe(topologyFingerprint(surface(saved).mesh))
    const renderer = new PrimitiveScene(); renderer.configure(saved.modeling, false)
    const before = Array.from(renderer.getNode('shape')!.geometry.getAttribute('position').array)
    renderer.configure(copy.model3d!.modeling, false)
    expect(Array.from(renderer.getNode('shape')!.geometry.getAttribute('position').array)).toEqual(before)
    renderer.dispose()
  })
})
