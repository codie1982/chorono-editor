import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { MirrorModifier, reflectLocalX } from './MirrorModifier'
import { mirroredIds } from './mirroredIds'
import { editPolyModifierStack as edit } from './polyStackActions'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { addPrimitive, updatePrimitive, type PrimitiveKind } from '../poly/primitiveSource'
import { appendFaceExtrude } from '../poly/editPolyActions'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { meshBorderEdges, meshElements } from '../poly/meshSnapshot'
import { meshConnectivity } from '../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { meshUvSource } from '../../uv/meshUvSource'
import { editPrimitiveUv, primitiveUvProjectionFaces } from '../../uv/primitiveUvChannels'
import { buildUvTopology } from '../../uv/uvTopology'
import { inspectUvWinding } from '../../uv/uvWinding'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { PrimitiveScene } from '../poly/PrimitiveScene'
import { emptyScene } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { topologyFingerprint } from './contracts'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
function source(kind: PrimitiveKind = 'plane') { return addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, kind, 'shape') }
const object = (data: ReturnType<typeof source>) => data.modeling!.objects[0]
const stage = (data: ReturnType<typeof source>) => evaluatePolyObject(object(data))
const add = (data: ReturnType<typeof source>, type: 'mirror' | 'xform' | 'select', id: string = type) => edit(data, 'shape', { kind: 'add', type, id })
const update = (data: ReturnType<typeof source>, id: string, settings: Record<string, unknown>) => edit(data, 'shape', { kind: 'update', id, settings })

/** Build one real modifier instance without scene/UI integration. */
const mirror = (id = 'mirror', offset = -1, enabled = true) => new MirrorModifier({ id, type: 'mirror', version: 1, enabled, settings: { offset } })

describe('Q1-F local X Mirror', () => {
  it('reflects analytic points around signed local plane offsets and is an involution', () => {
    expect(reflectLocalX({ x: 2, y: 3, z: -1 }, 0)).toEqual({ x: -2, y: 3, z: -1 })
    for (const offset of [-10, -1, 0, 2.25]) {
      const point = { x: 2.3, y: 3, z: -1 }
      expect(reflectLocalX(reflectLocalX(point, offset), offset).x).toBeCloseTo(point.x, 12)
      expect(reflectLocalX(point, offset).x + point.x).toBeCloseTo(2 * offset, 12)
    }
  })

  it.each(['box', 'sphere', 'cylinder', 'cone', 'plane'] as const)('admits native %s topology and preserves the source component', kind => {
    const data = source(kind), input = stage(data), mirrored = add(data, 'mirror'), result = stage(mirrored)
    expect(result.mesh.vertices.length).toBe(2 * input.mesh.vertices.length)
    expect(result.mesh.edges.length).toBe(2 * input.mesh.edges.length)
    expect(result.mesh.faces.length).toBe(2 * input.mesh.faces.length)
    expect(result.mesh.faces.slice(0, input.mesh.faces.length)).toEqual(input.mesh.faces)
    expect(meshBorderEdges(result.mesh).length).toBe(2 * meshBorderEdges(input.mesh).length)
    validateModel(mirrored)
  })

  it('keeps the Extrude source and generates two independent open prisms with consistent normals/tangents', () => {
    const data = appendFaceExtrude(source(), 'shape', 'f0', 2, 'extrude'), input = stage(data), before = JSON.stringify(data)
    const result = stage(add(data, 'mirror')), ids = mirroredIds('mirror', 'v', input.mesh.vertices.map(vertex => vertex.id))
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([16, 24, 10])
    expect(meshElements(result.mesh)).toHaveLength(2)
    expect(meshBorderEdges(result.mesh)).toHaveLength(8)
    expect(result.mesh.faces.slice(0, input.mesh.faces.length)).toEqual(input.mesh.faces)
    for (const vertex of input.mesh.vertices) {
      expect(result.mesh.vertices.find(value => value.id === ids.get(vertex.id))!.position).toEqual({ x: -2 - vertex.position.x, y: vertex.position.y, z: vertex.position.z })
    }
    const point = (id: string) => result.mesh.vertices.find(vertex => vertex.id === id)!.position
    for (const face of result.mesh.faces) {
      const [a, b, c] = face.corners.map(corner => point(corner.vertexId))
      const cross = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z).cross(new Vector3(c.x - a.x, c.y - a.y, c.z - a.z)).normalize()
      const n = face.corners[0].normal
      expect(cross.dot(new Vector3(n.x, n.y, n.z))).toBeCloseTo(1, 10)
    }
    const geometry = primitiveRenderGeometry(result.mesh, result.uv, true), tangents = modelBakeFrames(geometry, 0).tangents
    const half = tangents.length / 2
    for (let i = 3; i < half; i += 4) expect(tangents[i]).toBe(-tangents[half + i])
    geometry.dispose()
    expect(JSON.stringify(data)).toBe(before)
    expect(mirror('off', -1, false).execute(input, {})).toBe(input)
    const box = stage(add(source('box'), 'mirror'))
    expect([box.mesh.vertices.length, box.mesh.edges.length, box.mesh.faces.length]).toEqual([16, 24, 12])
    expect(meshBorderEdges(box.mesh)).toHaveLength(0)
  })

  it('maps stable IDs by stage/source identity across offsets, storage order, collisions and further Extrude', () => {
    const data = add(appendFaceExtrude(source(), 'shape', 'f0', 2, 'first'), 'mirror'), output = stage(data)
    const moved = stage(update(data, 'mirror', { offset: -2 }))
    expect(topologyFingerprint(moved.mesh)).toBe(topologyFingerprint(output.mesh))
    const input = stage(appendFaceExtrude(source(), 'shape', 'f0', 2, 'first'))
    const reordered = mirror().execute({ ...input, mesh: { ...input.mesh, vertices: [...input.mesh.vertices].reverse(), faces: [...input.mesh.faces].reverse(), edges: [...input.mesh.edges].reverse() } }, {})
    const sortedPositions = (value: typeof output) => value.mesh.vertices.map(vertex => [vertex.id, vertex.position]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    expect(sortedPositions(reordered)).toEqual(sortedPositions(output))
    const reserved = mirroredIds('probe', 'v', ['v0']).get('v0')!
    const collision = mirroredIds('probe', 'v', ['v0', reserved])
    expect(collision.get('v0')).not.toBe(reserved)
    expect(new Set(collision.values()).size).toBe(2)
    expect(new Set(output.mesh.vertices.map(vertex => vertex.id)).size).toBe(16)
    const other = mirror('different').execute(input, {})
    expect(other.mesh.vertices.map(vertex => vertex.id)).not.toEqual(output.mesh.vertices.map(vertex => vertex.id))
    const cap = mirroredIds('mirror', 'f', input.mesh.faces.map(face => face.id)).get('f0')!
    const edited = appendFaceExtrude(data, 'shape', cap, 1, 'next')
    expect(stage(edited).mesh.faces).toHaveLength(14)
    validateModel(edited)
  })

  it('keeps coincident plane vertices separate and mirrors the full input with an empty hard mask', () => {
    const input = { ...stage(source()), mask: [] }
    const result = mirror('coincident', 0).execute(input, {})
    expect(result.mesh.vertices).toHaveLength(8)
    expect(meshElements(result.mesh)).toHaveLength(2)
    expect(meshBorderEdges(result.mesh)).toHaveLength(8)
    expect(result.mask).toEqual([])
    expect(new Set(result.mesh.vertices.map(vertex => JSON.stringify(vertex.position))).size).toBe(4)
  })

  it('duplicates UV0/UV1 corner ownership, seam/cut/pin/winding, pack policies/groups and material slots', () => {
    let data = appendFaceExtrude(source(), 'shape', 'f0', 2, 'first'), input = stage(data), channel = input.uv.channels[0]
    const seeded = { ...input.uv, channels: [{ ...channel, cuts: channel.seams, pins: { h0: { uv: [0, 1] as const, weight: 2 } }, winding: { f0: -1 as const },
      packing: { version: 1 as const, tiles: {}, rules: [{ faces: ['f0'], policy: { rotation: true as const } }],
        groups: [{ id: 'group_pair', kind: 'stack' as const, bake: 'master' as const,
          members: [{ faces: ['f1'] }, { faces: ['f2'], matches: [{ master: 'f1', member: 'f2', shift: 1 }] }] }] } }] }
    data = updatePrimitive(data, 'shape', value => editPrimitiveUv(value, seeded, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object)
    data = editPrimitiveMaterial(data, 'shape', { faceIds: ['f0', 'f1'] }, { kind: 'new', id: 'pbr_cap', name: 'Cap' }).data
    input = stage(data)
    const result = stage(add(data, 'mirror')), faceIds = mirroredIds('mirror', 'f', input.mesh.faces.map(face => face.id)), cornerIds = mirroredIds('mirror', 'h', input.mesh.halfEdges.map(corner => corner.id))
    for (const before of input.uv.channels) {
      const after = result.uv.channels.find(channel => channel.id === before.id)!
      for (const [corner, point] of Object.entries(before.corners)) {
        const copiedPoint = after.corners[cornerIds.get(corner)!]
        expect(copiedPoint).not.toBe(point)
        expect(after.points[copiedPoint]).toEqual(before.points[point])
        expect(after.corners[corner]).toBe(point)
      }
      expect(after.seams).toHaveLength(before.seams!.length * 2)
      expect(after.cuts).toHaveLength(before.cuts!.length * 2)
      expect(after.pins![cornerIds.get('h0')!]).toEqual(before.pins!.h0)
      expect(after.winding![faceIds.get('f0')!]).toBe(1)
      expect(after.packing!.rules[1].faces).toEqual([faceIds.get('f0')!])
      expect(after.packing!.groups![1].members[1].matches![0]).toEqual({ master: faceIds.get('f1'), member: faceIds.get('f2'), shift: 3 })
      const topology = buildUvTopology(primitiveUvProjectionFaces(result.mesh), after, corner => after.corners[corner.id])
      expect(inspectUvWinding(topology).folded).toEqual([])
    }
    for (const [face, slot] of Object.entries(input.faceSlots)) expect(result.faceSlots[faceIds.get(face)!]).toBe(slot)
    validateModel(add(data, 'mirror'))
    const afterXForm = stage(update(add(add(data, 'mirror'), 'xform'), 'xform', { scale: { x: -1, y: 1, z: 1 } }))
    expect(afterXForm.uv.channels[0].packing!.groups!.map(group => group.members[1].matches![0].shift)).toEqual([3, 1])
  })

  it('inherits hard masks, has observable XForm order, replays upstream positions and rejects stale bindings', () => {
    let data = add(source(), 'select')
    data = edit(data, 'shape', { kind: 'select', id: 'select', vertexIds: ['v0'] })
    const output = stage(add(data, 'mirror'))
    expect(output.mask).toEqual(['v0', mirroredIds('mirror', 'v', stage(data).mesh.vertices.map(vertex => vertex.id)).get('v0')])
    const moved = update(add(source(), 'xform'), 'xform', { translation: { x: 1, y: 0, z: 0 } })
    const a = add(moved, 'mirror'), b = edit(a, 'shape', { kind: 'move', id: 'mirror', direction: -1 })
    expect(Math.min(...stage(a).mesh.vertices.map(vertex => vertex.position.x))).toBe(-3.5)
    expect(Math.min(...stage(b).mesh.vertices.map(vertex => vertex.position.x))).toBe(-1.5)
    const resized = updatePrimitive(a, 'shape', value => ({ ...value, geometry: { kind: 'plane', width: 2, depth: 1 } }))
    expect(Math.max(...stage(resized).mesh.vertices.map(vertex => vertex.position.x))).toBe(2)
    const selected = add(a, 'select'), saved = JSON.stringify(selected)
    expect(() => edit(selected, 'shape', { kind: 'toggle', id: 'mirror', enabled: false })).toThrow('Needs Rebind')
    expect(JSON.stringify(selected)).toBe(saved)
  })

  it('rejects invalid settings, position overflow and excessive output before publication', () => {
    const data = add(source(), 'mirror'), before = JSON.stringify(data)
    for (const offset of [NaN, Infinity, 100001]) expect(() => update(data, 'mirror', { offset })).toThrow('finite')
    expect(() => update(data, 'mirror', { unknownOption: true })).toThrow('finite')
    expect(() => update(data, 'mirror', { offset: 100000 })).toThrow('Invalid editable vertex')
    const vertices = Array.from({ length: 4098 }, (_, i) => ({ id: `v${i}`, position: { x: i % 3, y: Math.floor(i / 3), z: i % 3 === 2 ? 1 : 0 } }))
    const faces = Array.from({ length: 1366 }, (_, i) => ({ id: `f${i}`, outerHalfEdgeId: `h${i * 3}`,
      corners: [0, 1, 2].map(j => ({ vertexId: `v${i * 3 + j}`, halfEdgeId: `h${i * 3 + j}`, normal: { x: 0, y: -1, z: 0 }, uv: [j, 0] as const })) }))
    const mesh = meshConnectivity(vertices, faces)
    expect(() => meshSnapshotToEditableSource(mesh)).not.toThrow()
    expect(() => mirror().execute({ mesh, uv: meshUvSource(mesh), faceSlots: {}, mask: null }, {})).toThrow('budget')
    expect(JSON.stringify(data)).toBe(before)
  })

  it('preserves native Undo/Redo, Apply/Collapse, portable detail reopen, clone, render bounds and geometry buffers', () => {
    const data = appendFaceExtrude(source(), 'shape', 'f0', 2, 'first')
    const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }],
      assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const command = makeModel3DStackCommand(scene, 'model', 'shape', { kind: 'add', type: 'mirror', id: 'mirror' })!
    const next = command.execute(scene)
    expect(command.undo(next)).toEqual(scene)
    expect(command.execute(scene)).toEqual(next)
    const reopened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(draft.model(draft.initial)).toEqual(next.layers[0].model3d)
    const copy = cloneSingleLayer(reopened.layers[0]).clonedLayer
    expect(stage(copy.model3d!)).toEqual(stage(next.layers[0].model3d!))
    const baked = edit(next.layers[0].model3d!, 'shape', { kind: 'collapse' })
    expect(stage(baked).mesh).toEqual(stage(next.layers[0].model3d!).mesh)
    const renderer = new PrimitiveScene(); renderer.configure(next.layers[0].model3d!.modeling, false)
    const geometry = renderer.getNode('shape')!.geometry
    expect(geometry.boundingBox!.min.x).toBe(-2.5)
    expect(geometry.boundingBox!.max.x).toBe(.5)
    const positions = Array.from(geometry.getAttribute('position').array)
    renderer.configure(baked.modeling, false)
    expect(Array.from(renderer.getNode('shape')!.geometry.getAttribute('position').array)).toEqual(positions)
    renderer.dispose()
  })
})
