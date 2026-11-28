import { describe, expect, it } from 'vitest'
import { BevelModifier, defaultBevelSettings } from './BevelModifier'
import { editPolyModifierStack as edit } from './polyStackActions'
import { addPrimitive } from '../poly/primitiveSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { meshBorderEdges, meshElements } from '../poly/meshSnapshot'
import { triangulateMesh } from '../poly/meshTriangulation'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { topologyFingerprint } from './contracts'
import { emptyScene } from '../../../defaults'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = (kind: 'box' | 'plane' = 'box') => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, kind, 'shape')
const stage = (data = source()) => evaluatePolyObject(data.modeling!.objects[0])
const bevel = (settings: Readonly<Record<string, unknown>> = {}, enabled = true) => new BevelModifier({ id: 'bevel', type: 'bevel', version: 1, enabled, settings: { ...defaultBevelSettings, ...settings } })
const volume = (mesh: ReturnType<typeof stage>['mesh']) => {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  return triangulateMesh(mesh).reduce((sum, triangle) => {
    const [a, b, c] = triangle.corners.map(corner => positions.get(corner.vertexId)!)
    return sum + (a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)) / 6
  }, 0)
}

describe('M06 convex rolling-ball Bevel', () => {
  it('closes all twelve cube edges and eight corner junctions with the analytical one-segment volume', () => {
    const input = stage(), before = JSON.stringify(input), result = bevel({ width: .1 }).execute(input, {})
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([24, 48, 26])
    expect(meshBorderEdges(result.mesh)).toHaveLength(0); expect(meshElements(result.mesh)).toHaveLength(1)
    expect(result.mesh.vertices.length - result.mesh.edges.length + result.mesh.faces.length).toBe(2)
    expect(volume(result.mesh)).toBeCloseTo(1 - 6 * .1 ** 2 + 16 / 3 * .1 ** 3, 10)
    const larger = bevel({ width: .2 }).execute(input, {})
    expect(volume(larger.mesh)).toBeLessThan(volume(result.mesh))
    expect(JSON.stringify(input)).toBe(before)
  })

  it.each([2, 3, 8])('samples %i circular segments with fixed face contacts and manifold radial junctions', segments => {
    const input = stage(), flat = bevel({ width: .1 }).execute(input, {}), result = bevel({ width: .1, segments }).execute(input, {})
    expect(result.mesh.faces).toHaveLength(6 + 36 * segments)
    expect(meshBorderEdges(result.mesh)).toHaveLength(0)
    expect(result.mesh.vertices.length - result.mesh.edges.length + result.mesh.faces.length).toBe(2)
    expect(volume(result.mesh)).toBeGreaterThan(volume(flat.mesh)); expect(volume(result.mesh)).toBeLessThan(1)
    for (const vertex of flat.mesh.vertices) expect(result.mesh.vertices.find(value => value.id === vertex.id)?.position).toEqual(vertex.position)
    const geometry = primitiveRenderGeometry(result.mesh, result.uv, true)
    expect(Array.from(modelBakeFrames(geometry, 0).tangents).every(Number.isFinite)).toBe(true); geometry.dispose()
  })

  it('interpolates all UV channels without merging seams and transfers pins, winding, pack policy and slots', () => {
    const data = source(), object = data.modeling!.objects[0], input = stage(data), channel = input.uv.channels[0]
    const seeded = { ...input.uv, channels: [{ ...channel, pins: { h0: { uv: [.2, .3] as const } }, winding: { f0: -1 as const }, packing: { version: 1 as const, tiles: {}, rules: [{ faces: ['f0'], policy: { rotation: true as const } }] } }] }
    const changed = editPrimitiveUv(object, seeded, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object
    const result = bevel({ width: .1 }).execute({ ...evaluatePolyObject(changed), faceSlots: Object.fromEntries(input.mesh.faces.map(face => [face.id, 'slot'])) }, {})
    assertPrimitiveUvSource(result.uv, result.mesh)
    expect(Object.values(result.faceSlots)).toEqual(Array(26).fill('slot'))
    for (const channel of result.uv.channels) {
      expect(channel.pins).toEqual({ h0: { uv: [.2, .3] } }); expect(channel.winding).toEqual({ f0: -1 })
      expect(channel.packing!.rules[0].faces).toEqual(['f0'])
      expect(channel.seams).toHaveLength(result.mesh.edges.length)
      expect(new Set(Object.values(channel.corners)).size).toBe(result.mesh.halfEdges.length)
      const face = result.mesh.faces.find(face => face.id === 'f0')!
      const uvs = face.corners.map(corner => channel.points[channel.corners[corner.halfEdgeId]])
      expect(Math.min(...uvs.map(uv => uv[0]))).toBeCloseTo(.1, 10)
      expect(Math.max(...uvs.map(uv => uv[0]))).toBeCloseTo(.9, 10)
    }
  })

  it('keeps IDs width-independent, honors identity and inherits hard masks by source vertex', () => {
    const input = stage(), a = bevel({ width: .1 }).execute(input, {}), b = bevel({ width: .2 }).execute(input, {})
    expect(topologyFingerprint(a.mesh)).toBe(topologyFingerprint(b.mesh))
    expect(bevel({ width: 0 }).execute(input, {})).toBe(input); expect(bevel({}, false).execute(input, {})).toBe(input)
    expect(bevel().execute({ ...input, mask: [] }, {}).mask).toEqual([])
    expect(bevel().execute({ ...input, mask: ['v0'] }, {}).mask).toHaveLength(3)
  })

  it('roundtrips native Undo/Redo, portable source, detail draft, clone and Collapse', () => {
    const basis = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: source() }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const command = makeModel3DStackCommand(basis, 'model', 'shape', { kind: 'add', type: 'bevel', id: 'bevel' })!, next = command.execute(basis)
    expect(command.undo(next)).toEqual(basis); expect(command.execute(basis)).toEqual(next)
    const reopened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(draft.model(draft.initial).modeling).toEqual(next.layers[0].model3d!.modeling)
    const copy = cloneSingleLayer(reopened.layers[0]).clonedLayer
    expect(stage(copy.model3d!)).toEqual(stage(next.layers[0].model3d!))
    const collapsed = edit(next.layers[0].model3d!, 'shape', { kind: 'collapse' })
    expect(stage(collapsed)).toEqual(stage(next.layers[0].model3d!)); validateModel(collapsed)
  })

  it('rejects invalid profiles, widths, segments and resource budgets before mutation', () => {
    const input = stage(), before = JSON.stringify(input)
    for (const settings of [{ width: -1 }, { width: NaN }, { width: .5 }, { width: 1 }, { segments: 0 }, { segments: 9 }, { segments: 2.5 }, { profile: 'custom' }]) expect(() => bevel(settings).execute(input, {})).toThrow()
    expect(() => bevel().execute(stage(source('plane')), {})).toThrow('closed convex')
    const subdivided = edit(edit(source(), 'shape', { kind: 'add', type: 'subdivision', id: 'subd' }), 'shape', { kind: 'update', id: 'subd', settings: { levels: 4 } })
    expect(() => bevel().execute(stage(subdivided), {})).toThrow('budget')
    expect(JSON.stringify(input)).toBe(before)
  })
})
