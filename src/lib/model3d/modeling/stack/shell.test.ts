import { describe, expect, it } from 'vitest'
import { ShellModifier, defaultShellSettings } from './ShellModifier'
import { shellOffsets } from './shell/shellOffsets'
import { editPolyModifierStack as edit } from './polyStackActions'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { meshBorderEdges, meshElements } from '../poly/meshSnapshot'
import { meshBoundaryLoops } from '../poly/meshBoundaryLoops'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { triangulateMesh, meshFaceAreaVector } from '../poly/meshTriangulation'
import { addPrimitive, type PrimitiveKind } from '../poly/primitiveSource'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { topologyFingerprint } from './contracts'
import { emptyScene } from '../../../defaults'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = (kind: PrimitiveKind = 'plane') => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, kind, 'shape')
const object = (data: ReturnType<typeof source>) => data.modeling!.objects[0]
const stage = (data: ReturnType<typeof source>) => evaluatePolyObject(object(data))
const shell = (settings: Readonly<Record<string, unknown>> = {}, enabled = true) => new ShellModifier({ id: 'shell', type: 'shell', version: 1, enabled, settings: { ...defaultShellSettings, ...settings } })
const counts = (mesh: ReturnType<typeof stage>['mesh']) => [mesh.vertices.length, mesh.edges.length, mesh.faces.length]
const volume = (mesh: ReturnType<typeof stage>['mesh']) => {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  return triangulateMesh(mesh).reduce((sum, triangle) => {
    const [a, b, c] = triangle.corners.map(corner => positions.get(corner.vertexId)!)
    return sum + (a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)) / 6
  }, 0)
}

describe('Q1-F M05 Shell', () => {
  it('turns a unit quad with total thickness .2 m into a six-face closed box, with correct winding and UV tangents', () => {
    const input = stage(source()), before = JSON.stringify(input), result = shell({ inner: .1, outer: .1 }).execute(input, {})
    expect(counts(result.mesh)).toEqual([8, 12, 6])
    expect(meshBorderEdges(result.mesh)).toHaveLength(0); expect(meshElements(result.mesh)).toHaveLength(1)
    expect(volume(result.mesh)).toBeCloseTo(.2, 12)
    expect(Math.max(...result.mesh.vertices.map(vertex => vertex.position.y))).toBeCloseTo(.1, 12)
    expect(Math.min(...result.mesh.vertices.map(vertex => vertex.position.y))).toBeCloseTo(-.1, 12)
    const positions = new Map(result.mesh.vertices.map(vertex => [vertex.id, vertex.position]))
    for (const face of result.mesh.faces) {
      const area = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!)), normal = face.corners[0].normal
      expect((area.x * normal.x + area.y * normal.y + area.z * normal.z) / Math.hypot(area.x, area.y, area.z)).toBeCloseTo(1, 10)
    }
    const geometry = primitiveRenderGeometry(result.mesh, result.uv, true)
    expect(Array.from(modelBakeFrames(geometry, 0).tangents).every(Number.isFinite)).toBe(true); geometry.dispose()
    expect(JSON.stringify(input)).toBe(before)
  })

  it.each(['plane', 'box', 'sphere', 'cylinder', 'cone'] as const)('supports the native %s and closes only actual open boundaries', kind => {
    const data = edit(source(kind), 'shape', { kind: 'add', type: 'shell', id: 'shell' }), result = stage(data)
    validateModel(data); expect(meshBorderEdges(result.mesh)).toHaveLength(0)
    expect(meshElements(result.mesh)).toHaveLength(kind === 'plane' ? 1 : 2)
    expect(() => meshSnapshotToEditableSource(result.mesh)).not.toThrow()
  })

  it('keeps closed cube shells separate, fits even corner offsets and rejects an inverted inner component', () => {
    const input = stage(source('box')), result = shell({ outer: 0, inner: .1 }).execute(input, {})
    expect(counts(result.mesh)).toEqual([16, 24, 12]); expect(volume(result.mesh)).toBeCloseTo(1 - .8 ** 3, 12)
    const fitted = shellOffsets(input.mesh, 'even', 4), normal = shellOffsets(input.mesh, 'normal', 4)
    expect(fitted.get('v0')).toEqual({ x: -1, y: -1, z: -1 })
    expect(Math.hypot(...Object.values(normal.get('v0')!))).toBeCloseTo(1, 12)
    expect(() => shell({ inner: .75, outer: 0 }).execute(input, {})).toThrow('inverts')
    expect(() => shell({ miterLimit: 1 }).execute(input, {})).toThrow('miter')
  })

  it('solves a rank-one rotated plane without singularity and retains stable boundary loops across storage order', () => {
    let data = edit(source(), 'shape', { kind: 'add', type: 'xform', id: 'rotate' })
    data = edit(data, 'shape', { kind: 'update', id: 'rotate', settings: { rotation: { x: 35, y: 20, z: 10 } } })
    const input = stage(data), direction = shellOffsets(input.mesh, 'even', 4), n = input.mesh.faces[0].corners[0].normal
    for (const d of Array.from(direction.values())) expect(n.x * d.x + n.y * d.y + n.z * d.z).toBeCloseTo(1, 12)
    const result = shell({ inner: .1, outer: .2 }).execute(input, {})
    expect(volume(result.mesh)).toBeCloseTo(.3, 10)
    expect(meshBoundaryLoops(input.mesh).map(loop => loop.map(half => half.id))).toEqual(meshBoundaryLoops({ ...input.mesh, halfEdges: [...input.mesh.halfEdges].reverse() }).map(loop => loop.map(half => half.id)))
  })

  it('supports no-rim and zero/disabled identities, inheriting hard masks without cropping', () => {
    const input = stage(source())
    expect(shell({ inner: 0, outer: 0 }).execute(input, {})).toBe(input)
    expect(shell({}, false).execute(input, {})).toBe(input)
    const open = shell({ rim: false }).execute(input, {})
    expect(counts(open.mesh)).toEqual([8, 8, 2]); expect(meshBorderEdges(open.mesh)).toHaveLength(8)
    expect(meshElements(open.mesh)).toHaveLength(2)
    expect(shell().execute({ ...input, mask: [] }, {}).mask).toEqual([])
    expect(shell().execute({ ...input, mask: ['v0'] }, {}).mask).toHaveLength(2)
  })

  it('transfers two independent channels, pins, winding, pack policy, slots and generates separate normalized rim charts', () => {
    const data = source(), input = stage(data), channel = input.uv.channels[0]
    const uv = { ...input.uv, channels: [{ ...channel, pins: { h0: { uv: [.1, .2] as const } }, winding: { f0: -1 as const },
      packing: { version: 1 as const, tiles: {}, rules: [{ faces: ['f0'], policy: { rotation: true as const } }] } }] }
    const changed = editPrimitiveUv(object(data), uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object
    const seeded = { ...evaluatePolyObject(changed), faceSlots: { f0: 'slot' } }, result = shell().execute(seeded, {})
    for (const before of seeded.uv.channels) {
      const after = result.uv.channels.find(channel => channel.id === before.id)!
      expect(Object.keys(after.corners)).toHaveLength(24); expect(Object.keys(after.points)).toHaveLength(24)
      expect(Object.keys(after.pins!)).toHaveLength(2)
      expect(Object.values(after.winding!)).toEqual([-1, 1])
      expect(after.packing!.rules).toHaveLength(2)
      expect(after.seams).toHaveLength(9)
      const rimIds = result.mesh.faces.slice(2).flatMap(face => face.corners.map(corner => corner.halfEdgeId))
      for (const corner of rimIds) for (const value of after.points[after.corners[corner]]) expect(value).toBeGreaterThanOrEqual(0)
      expect(rimIds.map(id => after.points[after.corners[id]][0])).toContain(.25)
    }
    expect(Object.values(result.faceSlots)).toEqual(Array(6).fill('slot'))
    expect(topologyFingerprint(shell({ inner: .1, outer: .2, mode: 'normal' }).execute(input, {}).mesh)).toBe(topologyFingerprint(shell().execute(input, {}).mesh))
  })

  it('preserves native Undo/Redo, portable detail reopen, clone, Collapse and stable evaluated source', () => {
    const basis = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: source() }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const command = makeModel3DStackCommand(basis, 'model', 'shape', { kind: 'add', type: 'shell', id: 'shell' })!, next = command.execute(basis)
    expect(command.undo(next)).toEqual(basis); expect(command.execute(basis)).toEqual(next)
    const reopened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(draft.model(draft.initial).modeling).toEqual(next.layers[0].model3d!.modeling)
    const clone = cloneSingleLayer(reopened.layers[0]).clonedLayer
    expect(stage(clone.model3d!)).toEqual(stage(next.layers[0].model3d!))
    const collapsed = edit(next.layers[0].model3d!, 'shape', { kind: 'collapse' })
    expect(stage(collapsed)).toEqual(stage(next.layers[0].model3d!))
  })

  it('rejects invalid inputs, excessive output/collision work, stale bindings and nonfinite offsets atomically', () => {
    const input = stage(source()), before = JSON.stringify(input)
    for (const values of [{ inner: -1 }, { outer: 1001 }, { miterLimit: .5 }, { mode: 'bad' }, { segments: 2 }, { rim: 1 }, { inner: NaN }]) expect(() => shell(values).execute(input, {})).toThrow()
    const refined = edit(edit(source('box'), 'shape', { kind: 'add', type: 'subdivision', id: 'subd' }), 'shape', { kind: 'update', id: 'subd', settings: { levels: 4 } })
    expect(() => shell().execute(stage(refined), {})).toThrow('budget')
    expect(JSON.stringify(input)).toBe(before)
    const data = edit(edit(source(), 'shape', { kind: 'add', type: 'shell', id: 'shell' }), 'shape', { kind: 'add', type: 'select', id: 'select' })
    expect(() => edit(data, 'shape', { kind: 'toggle', id: 'shell', enabled: false })).toThrow('Needs Rebind')
  })
})
