import { describe, expect, it } from 'vitest'
import { SubdivisionModifier, defaultSubdivisionSettings, type SubdivisionSettings } from './SubdivisionModifier'
import { subdivideTopology } from './subdivision/subdivisionTopology'
import { editPolyModifierStack as edit } from './polyStackActions'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { addPrimitive, updatePrimitive, type PrimitiveKind } from '../poly/primitiveSource'
import { appendFaceExtrude } from '../poly/editPolyActions'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { meshBorderEdges, meshElements } from '../poly/meshSnapshot'
import { meshSnapshotToEditableSource, editableMeshSnapshot } from '../poly/editableMeshSource'
import { triangulateMesh } from '../poly/meshTriangulation'
import { editPrimitiveUv, primitiveUvProjectionFaces } from '../../uv/primitiveUvChannels'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { buildUvTopology, uvEdgeId } from '../../uv/uvTopology'
import { resolveUvPackGroup } from '../../uv/pack/uvPackGroups'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { PrimitiveScene } from '../poly/PrimitiveScene'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import { emptyScene } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { topologyFingerprint } from './contracts'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = (kind: PrimitiveKind = 'box') => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, kind, 'shape')
const object = (data: ReturnType<typeof source>) => data.modeling!.objects[0]
const stage = (data: ReturnType<typeof source>) => evaluatePolyObject(object(data))
const add = (data: ReturnType<typeof source>, type: 'subdivision' | 'mirror' | 'select' | 'xform' = 'subdivision', id: string = type) => edit(data, 'shape', { kind: 'add', type, id })
const update = (data: ReturnType<typeof source>, settings: Record<string, unknown>, id = 'subdivision') => edit(data, 'shape', { kind: 'update', id, settings })
const subdiv = (settings: Partial<SubdivisionSettings> = {}, enabled = true) => new SubdivisionModifier({ id: 'subdivision', type: 'subdivision', version: 1, enabled, settings: { ...defaultSubdivisionSettings, ...settings } })
const point = (mesh: ReturnType<typeof stage>['mesh'], id: string) => mesh.vertices.find(vertex => vertex.id === id)!.position
const stats = (mesh: ReturnType<typeof stage>['mesh']) => [mesh.vertices.length, mesh.edges.length, mesh.faces.length]
const creaseSettings = (input: ReturnType<typeof stage>, crease: number) => ({ crease, edgeIds: input.mesh.edges.map(edge => edge.id), inputFingerprint: topologyFingerprint(input.mesh) })

describe('Q1-F M16 Catmull–Clark Subdivision', () => {
  it('satisfies cube analytic stencils and the 6 → 24 → 96 quad acceptance; level 0 is exact identity', () => {
    const data = source(), input = stage(data), before = JSON.stringify(data)
    expect(subdiv({ levels: 0 }).execute(input, {})).toBe(input)
    expect(subdiv({}, false).execute(input, {})).toBe(input)
    const step = subdivideTopology(input.mesh, 'subdivision', 1, 'edgeAndCorner', new Map())
    const first = subdiv().execute(input, {}), second = subdiv({ levels: 2 }).execute(input, {})
    expect(stats(first.mesh)).toEqual([26, 48, 24])
    expect(stats(second.mesh)).toEqual([98, 192, 96])
    const original = point(first.mesh, 'v0')
    for (const axis of ['x', 'y', 'z'] as const) expect(original[axis]).toBeCloseTo(-5 / 18, 12)
    expect(point(first.mesh, step.facePoints.get('f0')!)).toEqual({ x: 0, y: 0, z: .5 })
    const edge = input.mesh.edges.find(edge => edge.vertices.includes('v0') && edge.vertices.includes('v1'))!
    expect(point(first.mesh, step.edgePoints.get(edge.id)!)).toEqual({ x: 0, y: -.375, z: -.375 })
    for (const result of [first, second]) {
      expect(meshBorderEdges(result.mesh)).toHaveLength(0)
      expect(meshElements(result.mesh)).toHaveLength(1)
      expect(result.mesh.faces.every(face => face.corners.length === 4)).toBe(true)
      expect(result.mesh.vertices.length - result.mesh.edges.length + result.mesh.faces.length).toBe(2)
    }
    expect(JSON.stringify(data)).toBe(before)
  })

  it.each(['box', 'sphere', 'cylinder', 'cone', 'plane'] as const)('refines native %s, preserves boundary topology and renders finite positions/normals/UVs', kind => {
    const input = stage(source(kind)), data = add(source(kind)), result = stage(data)
    expect(result.mesh.vertices.length).toBe(input.mesh.vertices.length + input.mesh.edges.length + input.mesh.faces.length)
    expect(result.mesh.faces.length).toBe(input.mesh.halfEdges.length)
    expect(meshBorderEdges(result.mesh).length).toBe(2 * meshBorderEdges(input.mesh).length)
    validateModel(data)
    const geometry = primitiveRenderGeometry(result.mesh, result.uv, true)
    expect(geometry.getAttribute('position').count).toBe(result.mesh.faces.length * 6)
    for (const attribute of ['position', 'normal', 'uv']) expect(Array.from(geometry.getAttribute(attribute).array).every(Number.isFinite)).toBe(true)
    expect(Array.from(modelBakeFrames(geometry, 0).tangents).every(Number.isFinite)).toBe(true)
    for (const face of result.mesh.faces) for (const corner of face.corners)
      expect(Math.hypot(corner.normal.x, corner.normal.y, corner.normal.z)).toBeCloseTo(1, 12)
    geometry.dispose()
  })

  it('implements smooth boundary and pinned one-face corners, including serialized settings', () => {
    const data = add(source('plane')), input = stage(source('plane'))
    const smooth = stage(update(data, { boundary: 'edgeOnly' })), pinned = stage(data)
    expect(stats(pinned.mesh)).toEqual([9, 12, 4])
    expect(point(smooth.mesh, 'v0')).toEqual({ x: -.375, y: 0, z: -.375 })
    expect(point(pinned.mesh, 'v0')).toEqual(point(input.mesh, 'v0'))
    const step = subdivideTopology(input.mesh, 'subdivision', 1, 'edgeOnly', new Map())
    for (const edge of input.mesh.edges) {
      const [a, b] = edge.vertices.map(id => point(input.mesh, id))
      expect(point(smooth.mesh, step.edgePoints.get(edge.id)!)).toEqual({ x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2 })
    }
    const saved = JSON.parse(JSON.stringify(update(data, { boundary: 'edgeOnly', levels: 2 })))
    expect(object(saved).modifierStack!.modifiers[0].settings).toMatchObject({ boundary: 'edgeOnly', levels: 2 })
    expect(meshBorderEdges(stage(saved).mesh)).toHaveLength(16)
  })

  it('uses fractional crease stencils, uniform decay and sharp normal fans without UV-driven normal splits', () => {
    const input = stage(source()), sharp = creaseSettings(input, 10)
    const smooth = subdiv().execute(input, {}), half = subdiv({ ...sharp, crease: .5 }).execute(input, {}), hard = subdiv(sharp).execute(input, {})
    expect(point(half.mesh, 'v0').x).toBeCloseTo((point(smooth.mesh, 'v0').x - .5) / 2, 12)
    expect(point(hard.mesh, 'v0')).toEqual(point(input.mesh, 'v0'))
    const first = subdivideTopology(input.mesh, 'subdivision', 1, 'edgeAndCorner', new Map(input.mesh.edges.map(edge => [edge.id, 2])))
    expect(Array.from(first.creases.values()).every(value => value === 1)).toBe(true)
    const next = subdivideTopology(first.mesh, 'subdivision', 2, 'edgeAndCorner', first.creases)
    expect(next.creases.size).toBe(0)
    expect(point(subdiv({ ...sharp, levels: 2 }).execute(input, {}).mesh, 'v0')).toEqual(point(input.mesh, 'v0'))
    expect(point(subdiv({ ...sharp, crease: 1, levels: 2 }).execute(input, {}).mesh, 'v0').x).toBeGreaterThan(-.5)
    const atVertex = (mesh: typeof hard.mesh) => mesh.faces.flatMap(face => face.corners.filter(corner => corner.vertexId === 'v0').map(corner => corner.normal))
    expect(new Set(atVertex(hard.mesh).map(normal => JSON.stringify(normal))).size).toBe(3)
    expect(new Set(atVertex(smooth.mesh).map(normal => JSON.stringify(normal))).size).toBe(1)
  })

  it('keeps stage IDs stable across upstream positions, levels, boundary/crease values and storage order', () => {
    const data = add(source()), input = stage(source()), original = stage(data)
    const resized = updatePrimitive(data, 'shape', value => ({ ...value, geometry: { kind: 'box', width: 2, height: 3, depth: 4 } }))
    expect(topologyFingerprint(stage(resized).mesh)).toBe(topologyFingerprint(original.mesh))
    expect(topologyFingerprint(stage(update(data, { boundary: 'edgeOnly' })).mesh)).toBe(topologyFingerprint(original.mesh))
    expect(topologyFingerprint(stage(update(data, creaseSettings(input, .25))).mesh)).toBe(topologyFingerprint(original.mesh))
    const reordered = { ...input, mesh: { ...input.mesh, vertices: [...input.mesh.vertices].reverse(), edges: [...input.mesh.edges].reverse(), faces: [...input.mesh.faces].reverse() } }
    expect(subdiv().execute(reordered, {}).mesh).toEqual(original.mesh)
    expect(stage(update(update(data, { levels: 2 }), { levels: 1 }))).toEqual(original)
    const twice = stage(add(data, 'subdivision', 'another'))
    expect(stats(twice.mesh)).toEqual([98, 192, 96])
    expect(new Set(twice.mesh.halfEdges.map(half => half.id)).size).toBe(384)
    const plane = add(source('plane')), cap = stage(plane).mesh.faces[0].id
    expect(() => validateModel(appendFaceExtrude(plane, 'shape', cap, .2, 'further'))).not.toThrow()
  })

  it('distinguishes a dart, a two-edge crease and a three-edge corner with fractional rule transitions', () => {
    const input = stage(source()), adjacent = input.mesh.edges.filter(edge => edge.vertices.includes('v0'))
    const smooth = subdiv().execute(input, {}), binding = { inputFingerprint: topologyFingerprint(input.mesh), crease: 10 }
    const dart = subdiv({ ...binding, edgeIds: [adjacent[0].id] }).execute(input, {})
    expect(point(dart.mesh, 'v0')).toEqual(point(smooth.mesh, 'v0'))
    const pair = adjacent.slice(0, 2), pairIds = pair.map(edge => edge.id)
    const result = subdiv({ ...binding, edgeIds: pairIds }).execute(input, {})
    const neighbors = pair.map(edge => point(input.mesh, edge.vertices.find(id => id !== 'v0')!)), p = point(input.mesh, 'v0')
    for (const axis of ['x', 'y', 'z'] as const) expect(point(result.mesh, 'v0')[axis]).toBeCloseTo(.75 * p[axis] + .125 * (neighbors[0][axis] + neighbors[1][axis]), 12)
    const fractional = subdiv({ ...binding, edgeIds: pairIds, crease: .25 }).execute(input, {})
    for (const axis of ['x', 'y', 'z'] as const) expect(point(fractional.mesh, 'v0')[axis]).toBeCloseTo(.75 * point(smooth.mesh, 'v0')[axis] + .25 * point(result.mesh, 'v0')[axis], 12)
    expect(point(subdiv({ ...binding, edgeIds: adjacent.map(edge => edge.id) }).execute(input, {}).mesh, 'v0')).toEqual(p)
  })

  it('refines each UV channel independently and maps pins, seam/cuts, slots, winding and pack stack matches', () => {
    let data = source(), input = stage(data), channel = input.uv.channels[0]
    const edge = uvEdgeId(...input.mesh.edges[0].vertices)
    const uv = { ...input.uv, channels: [{ ...channel, seams: [edge], cuts: [edge], pins: { h0: { uv: [.2, .3] as const, weight: 2 } }, winding: { f0: 1 as const },
      packing: { version: 1 as const, tiles: {}, rules: [{ faces: ['f0'], policy: { rotation: true as const } }], groups: [{ id: 'group_pair', kind: 'stack' as const, bake: 'master' as const,
        members: [{ faces: ['f0'] }, { faces: ['f1'], matches: [{ master: 'f0', member: 'f1', shift: 1 }] }] }] } }] }
    data = updatePrimitive(data, 'shape', value => editPrimitiveUv(value, uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object)
    data = editPrimitiveMaterial(data, 'shape', { faceIds: ['f0'] }, { kind: 'new', id: 'pbr_cap', name: 'Cap' }).data
    input = stage(data)
    const result = stage(add(data)), step = subdivideTopology(input.mesh, 'subdivision', 1, 'edgeAndCorner', new Map())
    for (const before of input.uv.channels) {
      const after = result.uv.channels.find(channel => channel.id === before.id)!
      expect(after.set).toBe(before.set)
      expect(Object.keys(after.points)).toHaveLength(54)
      expect(after.seams).toHaveLength(2); expect(after.cuts).toEqual(after.seams)
      expect(after.pins![step.childCorners.get('h0')![0]]).toEqual(before.pins!.h0)
      expect(after.packing!.rules[0].faces).toEqual(step.childFaces.get('f0'))
      const group = after.packing!.groups![0]
      expect(group.members[1].matches).toEqual(step.childFaces.get('f0')!.map((master, i) => ({ master, member: step.childFaces.get('f1')![(i + 1) % 4], shift: 0 })))
      const topology = buildUvTopology(primitiveUvProjectionFaces(result.mesh), after, corner => after.corners[corner.id])
      expect(topology.islands.size).toBe(6)
      expect(resolveUvPackGroup(topology, group)).toBeDefined()
      for (const id of step.childFaces.get('f0')!) expect(after.winding![id]).toBe(1)
      for (const corner of input.mesh.faces[0].corners)
        expect(after.points[after.corners[step.childCorners.get(corner.halfEdgeId)![0]]]).toEqual(before.points[before.corners[corner.halfEdgeId]])
    }
    for (const face of step.childFaces.get('f0')!) expect(result.faceSlots[face]).toBe(input.faceSlots.f0)
    expect(result.faceSlots.f0).toBeUndefined()
    assertPrimitiveUvSource(result.uv, result.mesh)
    validateModel(add(data))
    validateModel(update(add(data), { levels: 2 }))
  })

  it('retains welded UV ownership while keeping explicit coincident seam sides apart', () => {
    const input = stage(source()), channel = input.uv.channels[0]
    const points = Object.fromEntries(input.mesh.vertices.map((vertex, i) => [`p${i}`, [vertex.position.x, vertex.position.y] as const]))
    const corners = Object.fromEntries(input.mesh.halfEdges.map(half => [half.id, `p${Number(half.from.slice(1))}`]))
    const joined = { ...input, uv: { version: 1 as const, channels: [{ ...channel, points, corners }] } }
    const result = subdiv().execute(joined, {})
    expect(Object.keys(result.uv.channels[0].points)).toHaveLength(26)
    const edge = input.mesh.edges[0], seam = uvEdgeId(...edge.vertices)
    const cut = subdiv().execute({ ...joined, uv: { version: 1, channels: [{ ...joined.uv.channels[0], seams: [seam], cuts: [seam] }] } }, {})
    expect(Object.keys(cut.uv.channels[0].points)).toHaveLength(27)
    expect(stats(cut.mesh)).toEqual(stats(result.mesh))
  })

  it('inherits hard masks conservatively and rejects stale downstream/crease bindings atomically', () => {
    const input = stage(source())
    expect(subdiv().execute({ ...input, mask: [] }, {}).mask).toEqual([])
    expect(subdiv().execute({ ...input, mask: ['v0'] }, {}).mask).toEqual(['v0'])
    expect(subdiv().execute({ ...input, mask: input.mesh.vertices.map(vertex => vertex.id) }, {}).mask).toHaveLength(26)
    let data = add(add(source()), 'select'), before = JSON.stringify(data)
    expect(() => update(data, { levels: 2 })).toThrow('Needs Rebind')
    expect(JSON.stringify(data)).toBe(before)
    data = update(add(add(source(), 'mirror')), creaseSettings(stage(add(source(), 'mirror')), 1))
    before = JSON.stringify(data)
    expect(() => edit(data, 'shape', { kind: 'toggle', id: 'mirror', enabled: false })).toThrow('Needs Rebind')
    expect(JSON.stringify(data)).toBe(before)
    const extruded = appendFaceExtrude(source('plane'), 'shape', 'f0', 2, 'extrude'), mirrored = add(extruded, 'mirror')
    expect(stats(stage(add(mirrored)).mesh)).toEqual([50, 88, 40])
    expect(meshElements(stage(add(mirrored)).mesh)).toHaveLength(2)
    expect(meshBorderEdges(stage(add(mirrored)).mesh)).toHaveLength(16)
  })

  it('rejects malformed settings and exponential budget overflow without changing source or Undo', () => {
    const data = add(source()), before = JSON.stringify(data)
    for (const levels of [-1, 1.5, 5, NaN, Infinity]) expect(() => update(data, { levels })).toThrow(/Levels|finite/)
    for (const settings of [{ boundary: 'bad' }, { crease: -1 }, { crease: 11 }, { crease: NaN }, { simple: true }, { edgeIds: ['e0', 'e0'] }])
      expect(() => update(data, settings)).toThrow(/Subdivision|finite/)
    expect(() => update(add(source('sphere')), { levels: 3 })).toThrow('budget')
    expect(() => update(data, { edgeIds: ['missing'], inputFingerprint: '' })).toThrow('Needs Rebind')
    expect(JSON.stringify(data)).toBe(before)
    expect(stats(stage(update(data, { levels: 4 })).mesh)).toEqual([1538, 3072, 1536])
  })

  it('admits nonplanar refined quads consistently for persistence/render/picking, retaining planar-only Extrude', () => {
    const data = add(source()), result = stage(data), mesh = result.mesh
    expect(triangulateMesh(mesh)).toHaveLength(48)
    const saved = meshSnapshotToEditableSource(mesh)
    expect(meshSnapshotToEditableSource(editableMeshSnapshot(JSON.parse(JSON.stringify(saved))))).toEqual(saved)
    expect(() => triangulateMesh(mesh, { planarOnly: true })).toThrow('nonplanar')
    expect(() => appendFaceExtrude(data, 'shape', mesh.faces[0].id, .1, 'bad')).toThrow('nonplanar')
    const sourceMesh = stage(source('cylinder')).mesh
    const bad = { ...sourceMesh, vertices: sourceMesh.vertices.map(vertex => vertex.id === 'v1' ? { ...vertex, position: { ...vertex.position, y: vertex.position.y + .1 } } : vertex) }
    expect(() => triangulateMesh(bad)).toThrow('nonplanar')
  })

  it('preserves native Undo/Redo, portable detail reopen, clone, Apply Through/Collapse and renderer buffers/bounds', () => {
    const data = source(), scene = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }],
      assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const command = makeModel3DStackCommand(scene, 'model', 'shape', { kind: 'add', type: 'subdivision', id: 'subdivision' })!
    const next = command.execute(scene)
    expect(command.undo(next)).toEqual(scene); expect(command.execute(scene)).toEqual(next)
    const reopened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(draft.model(draft.initial)).toEqual(next.layers[0].model3d)
    const copy = cloneSingleLayer(reopened.layers[0]).clonedLayer
    expect(copy.model3d).not.toBe(next.layers[0].model3d)
    expect(stage(copy.model3d!)).toEqual(stage(next.layers[0].model3d!))
    const through = edit(next.layers[0].model3d!, 'shape', { kind: 'applyThrough', id: 'subdivision' })
    const collapsed = edit(next.layers[0].model3d!, 'shape', { kind: 'collapse' })
    expect(stage(through)).toEqual(stage(collapsed)); expect(stage(collapsed)).toEqual(stage(next.layers[0].model3d!))
    const renderer = new PrimitiveScene(); renderer.configure(next.layers[0].model3d!.modeling, false)
    const geometry = renderer.getNode('shape')!.geometry
    expect(geometry.boundingBox!.min.x).toBe(-.5); expect(geometry.boundingBox!.max.x).toBe(.5)
    const positions = Array.from(geometry.getAttribute('position').array), normals = Array.from(geometry.getAttribute('normal').array)
    renderer.configure(collapsed.modeling, false)
    expect(Array.from(renderer.getNode('shape')!.geometry.getAttribute('position').array)).toEqual(positions)
    expect(Array.from(renderer.getNode('shape')!.geometry.getAttribute('normal').array)).toEqual(normals)
    renderer.dispose()
  })
})
