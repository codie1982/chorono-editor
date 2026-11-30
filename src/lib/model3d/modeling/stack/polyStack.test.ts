import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { addPrimitive, updatePrimitive } from '../poly/primitiveSource'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { appendFaceExtrude } from '../poly/editPolyActions'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { editPolyModifierStack as edit } from './polyStackActions'
import { polyModifierRecords } from './polyStackSource'
import { defaultXFormSettings, xformMatrix } from './XFormModifier'
import { XFormModifier } from './XFormModifier'
import { topologyFingerprint } from './contracts'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import { editPrimitiveUv, primitiveUvSource, primitiveUvProjectionFaces } from '../../uv/primitiveUvChannels'
import { buildUvTopology } from '../../uv/uvTopology'
import { expectedUvWinding, inspectUvWinding } from '../../uv/uvWinding'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { emptyScene } from '../../../defaults'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = () => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'plane', 'shape')
const object = (data: ReturnType<typeof source>) => data.modeling!.objects[0]
const stage = (data: ReturnType<typeof source>) => evaluatePolyObject(object(data))
const add = (data: ReturnType<typeof source>, type: 'editPoly' | 'select' | 'xform', id: string = type) => edit(data, 'shape', { kind: 'add', type, id })
const update = (data: ReturnType<typeof source>, id: string, settings: Record<string, unknown>) => edit(data, 'shape', { kind: 'update', id, settings })

describe('Q1-E retained-base modifier stack', () => {
  it('adapts legacy M48 without rewriting, and appends Extrude to an enabled tail', () => {
    const legacy = appendFaceExtrude(source(), 'shape', 'f0', 2, 'first'), before = JSON.stringify(legacy)
    expect(polyModifierRecords(object(legacy))[0].settings.source).toEqual(object(legacy).editPoly)
    expect(stage(legacy).mesh.faces).toHaveLength(5)
    expect(JSON.stringify(legacy)).toBe(before)
    const adopted = add(legacy, 'xform')
    expect(object(adopted).editPoly).toBeUndefined()
    expect(stage(adopted).mesh).toEqual(stage(legacy).mesh)
    const next = appendFaceExtrude(adopted, 'shape', 'f0', 1, 'second')
    expect(polyModifierRecords(object(next)).map(record => record.type)).toEqual(['editPoly', 'xform', 'editPoly'])
    expect(stage(next).mesh.faces).toHaveLength(9)
    const explicit = appendFaceExtrude(add(source(), 'editPoly'), 'shape', 'f0', 2, 'third')
    expect(polyModifierRecords(object(explicit))).toHaveLength(1)
    expect(stage(explicit).mesh.faces).toHaveLength(5)
  })

  it('uses exact hard masks and disabled Select restores its input mask', () => {
    let data = add(add(source(), 'select'), 'xform')
    data = edit(data, 'shape', { kind: 'select', id: 'select', vertexIds: ['v0', 'v3'] })
    data = update(data, 'xform', { translation: { x: 0, y: 1, z: 0 } })
    expect(stage(data).mesh.vertices.map(vertex => vertex.position.y)).toEqual([1, 0, 0, 1])
    const masked = stage(data), normal = masked.mesh.faces[0].corners[0].normal
    const p = masked.mesh.vertices.map(vertex => vertex.position)
    const edge = new Vector3(p[1].x - p[0].x, p[1].y - p[0].y, p[1].z - p[0].z)
    expect(edge.dot(new Vector3(normal.x, normal.y, normal.z))).toBeCloseTo(0, 10)
    const none = edit(data, 'shape', { kind: 'select', id: 'select', vertexIds: [] })
    expect(stage(none).mesh).toEqual(stage(source()).mesh)
    const bypass = edit(none, 'shape', { kind: 'toggle', id: 'select', enabled: false })
    expect(stage(bypass).mesh.vertices.every(vertex => vertex.position.y === 1)).toBe(true)
    expect(stage(edit(bypass, 'shape', { kind: 'toggle', id: 'xform', enabled: false })).mesh).toEqual(stage(source()).mesh)
  })

  it('executes pivot/gizmo transforms without accumulation and preserves IDs, UVs, normals and tangent signs', () => {
    const data = update(add(source(), 'xform'), 'xform', { rotation: { x: 0, y: 0, z: 90 }, pivot: { x: 1, y: 0, z: 0 }, scale: { x: 2, y: 1, z: 3 } })
    const result = stage(data), settings = polyModifierRecords(object(data))[0].settings
    const matrix = xformMatrix(settings), inverse = matrix.clone().invert()
    for (const vertex of result.mesh.vertices) {
      const original = stage(source()).mesh.vertices.find(value => value.id === vertex.id)!.position
      const restored = new Vector3(vertex.position.x, vertex.position.y, vertex.position.z).applyMatrix4(inverse)
      expect(restored.distanceTo(new Vector3(original.x, original.y, original.z))).toBeLessThan(1e-10)
    }
    const gizmo = xformMatrix({ ...defaultXFormSettings, translation: { x: 1, y: 0, z: 0 }, gizmoRotation: { x: 0, y: 0, z: 90 } })
    expect(new Vector3().applyMatrix4(gizmo).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-10)
    expect(stage(data)).toEqual(result)
    expect(topologyFingerprint(result.mesh)).toBe(topologyFingerprint(stage(source()).mesh))
    const reflected = stage(update(data, 'xform', { scale: { x: -2, y: 1, z: 3 } }))
    expect(reflected.mesh.faces[0].corners.map(corner => corner.halfEdgeId)).toEqual([...result.mesh.faces[0].corners].reverse().map(corner => corner.halfEdgeId))
    expect(reflected.uv).toEqual(result.uv)
    const render = primitiveRenderGeometry(result.mesh, result.uv, true), mirror = primitiveRenderGeometry(reflected.mesh, reflected.uv, true)
    const a = modelBakeFrames(render, 0), b = modelBakeFrames(mirror, 0)
    expect(a.tangents[3]).toBe(-b.tangents[3])
    for (const n of reflected.mesh.faces[0].corners.map(corner => corner.normal)) expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 10)
    render.dispose(); mirror.dispose()
    const modifier = new XFormModifier({ id: 'disabled', type: 'xform', version: 1, enabled: false, settings })
    expect(modifier.execute(result, {})).toBe(result)
  })

  it('honors order, upstream replay and atomic Needs Rebind on invalid reorder/remove', () => {
    const data = update(add(appendFaceExtrude(source(), 'shape', 'f0', 2, 'first'), 'xform'), 'xform', { scale: { x: 1, y: 2, z: 1 } })
    const reordered = edit(data, 'shape', { kind: 'move', id: 'xform', direction: -1 })
    expect(Math.max(...stage(data).mesh.vertices.map(vertex => vertex.position.y))).toBe(4)
    expect(Math.max(...stage(reordered).mesh.vertices.map(vertex => vertex.position.y))).toBe(2)
    const selected = add(data, 'select'), original = JSON.stringify(selected)
    expect(() => edit(selected, 'shape', { kind: 'move', id: 'select', direction: -1 })).not.toThrow()
    expect(() => edit(selected, 'shape', { kind: 'remove', id: 'edit_first' })).toThrow('Needs Rebind')
    expect(JSON.stringify(selected)).toBe(original)
    const resized = updatePrimitive(data, 'shape', value => ({ ...value, geometry: { kind: 'plane', width: 3, depth: 2 } }))
    expect(stage(resized).mesh.vertices.every(vertex => Math.abs(vertex.position.x) === 1.5)).toBe(true)
  })

  it('reuses unchanged prefixes and returns to the base after an inverse modifier', () => {
    let data = update(add(source(), 'xform'), 'xform', { translation: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 90 }, scale: { x: 2, y: 2, z: 2 } })
    data = add(data, 'xform', 'inverse')
    const prefix = evaluatePolyObject(object(data), 1)
    const restored = update(data, 'inverse', { translation: { x: -1, y: .5, z: -1.5 }, rotation: { x: 0, y: 0, z: -90 }, scale: { x: .5, y: .5, z: .5 } })
    expect(evaluatePolyObject(object(restored), 1)).toBe(prefix)
    expect(stage(restored)).toBe(stage(restored))
    const base = stage(source()).mesh
    for (const vertex of stage(restored).mesh.vertices) {
      const target = base.vertices.find(value => value.id === vertex.id)!.position
      expect(new Vector3(vertex.position.x, vertex.position.y, vertex.position.z).distanceTo(new Vector3(target.x, target.y, target.z))).toBeLessThan(1e-10)
    }
  })

  it('reverses authored UV winding intent with reflected face loops without moving UV points', () => {
    let data = source()
    const input = stage(data), channel = input.uv.channels[0]
    const expected = expectedUvWinding(buildUvTopology(primitiveUvProjectionFaces(input.mesh), channel, corner => channel.corners[corner.id])).get('f0')!
    data = updatePrimitive(data, 'shape', value => ({ ...value, uv: { ...input.uv, channels: [{ ...channel, winding: { f0: expected } }] } }))
    const reflected = stage(update(add(data, 'xform'), 'xform', { scale: { x: -1, y: 1, z: 1 } }))
    expect(reflected.uv.channels[0].winding!.f0).toBe(-expected)
    expect(reflected.uv.channels[0].points).toEqual(channel.points)
    expect(inspectUvWinding(buildUvTopology(primitiveUvProjectionFaces(reflected.mesh), reflected.uv.channels[0], corner => reflected.uv.channels[0].corners[corner.id])).folded).toEqual([])
  })

  it('preserves UV/material edits across new stages and bakes prefixes with mask and source IDs', () => {
    let data = add(add(appendFaceExtrude(source(), 'shape', 'f0', 2, 'first'), 'select'), 'xform')
    data = edit(data, 'shape', { kind: 'select', id: 'select', vertexIds: [] })
    const uv = primitiveUvSource(object(data), stage(data).mesh)
    const edited = editPrimitiveUv(object(data), uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' })
    data = updatePrimitive(data, 'shape', () => edited.object)
    data = editPrimitiveMaterial(data, 'shape', { faceIds: ['f1'] }, { kind: 'new', id: 'pbr_side', name: 'Side' }).data
    data = update(data, 'xform', { translation: { x: 4, y: 0, z: 0 } })
    const baked = edit(data, 'shape', { kind: 'applyThrough', id: 'select' })
    expect(object(baked).modifierStack!.baseMask).toEqual([])
    expect(stage(baked)).toEqual(stage(data))
    const appended = add(data, 'xform', 'last')
    expect(stage(appended)).toEqual(stage(data))
    const collapsed = edit(appended, 'shape', { kind: 'collapse' })
    expect(object(collapsed).modifierStack).toBeUndefined()
    expect(stage(collapsed).mesh).toEqual(stage(data).mesh)
    expect(stage(collapsed).uv.channels).toHaveLength(2)
    expect(stage(collapsed).faceSlots).toEqual(stage(data).faceSlots)
    validateModel(collapsed)
  })

  it('rejects singular/partial reflection, malformed/unknown stages, unsafe settings and invalid output', () => {
    const data = add(add(source(), 'select'), 'xform'), original = JSON.stringify(data)
    expect(() => update(data, 'xform', { scale: { x: 0, y: 1, z: 1 } })).toThrow('Singular')
    const partial = edit(data, 'shape', { kind: 'select', id: 'select', vertexIds: ['v0'] })
    expect(() => update(partial, 'xform', { scale: { x: -1, y: 1, z: 1 } })).toThrow('Partial-mask')
    expect(() => update(partial, 'xform', { translation: { x: 0, y: 1, z: 0 } })).toThrow('nonplanar')
    expect(() => update(data, 'xform', { translation: { x: NaN, y: 0, z: 0 } })).toThrow()
    expect(() => update(data, 'xform', { privateField: true })).toThrow('Invalid XForm')
    expect(() => add(data, 'xform')).toThrow('Duplicate')
    expect(() => validateModel({ ...data, modeling: { ...data.modeling!, objects: [{ ...object(data), editPoly: { version: 1, id: 'ambiguous', operations: [] } }] } })).toThrow('Invalid 3D modifier stack')
    expect(JSON.stringify(data)).toBe(original)
    const raw = JSON.parse(original)
    raw.modeling.objects[0].modifierStack.modifiers[1].enabled = false
    raw.modeling.objects[0].modifierStack.outputs = { xform: { uv: null } }
    expect(() => validateModel(raw)).toThrow('UV override')
    delete raw.modeling.objects[0].modifierStack.outputs
    raw.modeling.objects[0].modifierStack.modifiers[1].type = 'unregistered'
    expect(() => validateModel(raw)).toThrow('Unknown modifier')
    const legacy = JSON.parse(JSON.stringify(source()))
    legacy.version = 5; legacy.modeling.version = 2; legacy.modeling.objects[0].editPoly = null
    expect(() => validateModel(legacy)).toThrow('Invalid Edit Poly')
  })

  it('keeps native Undo/Redo, portable reopen, detail drafts and detached clone equivalent', () => {
    const data = appendFaceExtrude(source(), 'shape', 'f0', 2, 'first')
    const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }],
      assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const command = makeModel3DStackCommand(scene, 'model', 'shape', { kind: 'add', id: 'xform', type: 'xform' })!
    const next = command.execute(scene)
    expect(command.undo(next).layers[0]).toBe(scene.layers[0])
    expect(command.execute(scene)).toEqual(next)
    expect(() => command.execute({ ...scene, layers: [{ ...scene.layers[0] }] })).toThrow('changed')
    const reopened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(draft.model(draft.initial)).toEqual(reopened.layers[0].model3d)
    const copy = cloneSingleLayer(reopened.layers[0]).clonedLayer
    expect(stage(copy.model3d!)).toEqual(stage(next.layers[0].model3d!))
    expect(copy.model3d!.modeling!.objects[0].modifierStack).not.toBe(object(next.layers[0].model3d!).modifierStack)
  })
})
