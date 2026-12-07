import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import '../../registry/bootstrap'
import { newModelLayer } from '../source/modelDefaults'
import { addPrimitive, newPrimitive } from '../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot } from '../modeling/poly/meshSnapshot'
import { primitiveRenderGeometry } from '../modeling/poly/PrimitiveRenderGeometry'
import { assertPrimitiveUvSource, editPrimitiveUv, editPrimitiveUvEdges, primitiveUvProjectionFaces, primitiveUvSource, projectPrimitiveUv } from './primitiveUvChannels'
import { projectUvFaces } from './uvProjection'
import { buildUvTopology, uvCornerPointId, uvCutCorners, uvProjectionBoundaryCuts } from './uvTopology'

it('promotes legacy UVs without changing uploaded coordinates and writes an independent second attribute', () => {
  const box = newPrimitive('box', 'boxA'), mesh = primitiveMeshSnapshot(box.geometry)
  const legacy = primitiveRenderGeometry(mesh)
  const source = primitiveUvSource(box, mesh)
  const first = source.channels[0]
  const twin = editPrimitiveUv(box, source, { kind: 'duplicate', channelId: first.id, id: 'uv_detail' }).object
  const ordered = editPrimitiveUv(twin, twin.uv!, { kind: 'reorder', channelId: 'uv_detail', offset: -1 }).object
  const edited = editPrimitiveUv(ordered, ordered.uv!, { kind: 'point', channelId: 'uv_detail', pointId: 'p0', uv: [.25, .75] }).object
  const [detail, base] = edited.uv!.channels
  expect([base.id, detail.id, base.set, detail.set]).toEqual([first.id, 'uv_detail', 0, 1])
  expect(base.points.p0).toEqual([0, 1])
  const rendered = primitiveRenderGeometry(mesh, edited.uv)
  expect(rendered.getAttribute('uv').array).toEqual(legacy.getAttribute('uv').array)
  expect(rendered.getAttribute('position').array).toEqual(legacy.getAttribute('position').array)
  expect(Array.from(rendered.getAttribute('uv1').array.slice(0, 2))).toEqual([.25, .25])
  const opening = newModelLayer('model', 'asset')
  const model3d = addPrimitive(opening.model3d!, {
    revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [],
  }, 'box', box.id)
  model3d.modeling!.objects[0] = edited
  const saved = parseSceneJson(JSON.stringify({ ...emptyScene(), layers: [{ ...opening, model3d }],
    assets: [{ id: 'asset', type: 'model3d', name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }), true)
  expect(saved.layers[0].model3d?.modeling?.objects[0].uv).toEqual(edited.uv)
  legacy.dispose()
  rendered.dispose()
})

it('keeps coincident UV points independent and rejects cross-vertex ownership and missing coverage', () => {
  const box = newPrimitive('box', 'boxA'), mesh = primitiveMeshSnapshot(box.geometry)
  const source = primitiveUvSource(box, mesh)
  const channel = source.channels[0]
  expect(channel.points.p0).toEqual(channel.points.p4)
  expect(channel.corners.h0).not.toBe(channel.corners.h4)
  const { h0, ...missing } = channel.corners
  expect(() => assertPrimitiveUvSource({ ...source, channels: [{ ...channel, corners: missing }] }, 'box')).toThrow('cover')
  expect(() => assertPrimitiveUvSource({ ...source, channels: [{ ...channel, corners: { ...channel.corners, h1: h0 } }] }, 'box')).toThrow('ownership')
  expect(() => editPrimitiveUv(box, source, { kind: 'point', channelId: channel.id, pointId: 'p0', uv: [NaN, 0] })).toThrow('point')
})

it('projects only one logical box face after splitting its shared UV corner', () => {
  const box = newPrimitive('box', 'boxA'), mesh = primitiveMeshSnapshot(box.geometry)
  const source = primitiveUvSource(box, mesh)
  const channel = source.channels[0]
  const selected = mesh.faces[0].corners[0]
  const shared = mesh.faces.slice(1).flatMap(face => face.corners).find(corner => corner.vertexId === selected.vertexId)!
  const keep = channel.corners[shared.halfEdgeId]
  const { [channel.corners[selected.halfEdgeId]]: unused, ...points } = channel.points
  const welded = { ...source, channels: [{ ...channel, points, corners: { ...channel.corners, [selected.halfEdgeId]: keep } }] }
  const uv = projectUvFaces(primitiveUvProjectionFaces(mesh).slice(0, 1), { kind: 'planar', axis: 'z' })
  const [projected] = projectPrimitiveUv(box, welded, channel.id, uv).uv!.channels
  expect(projected.corners[selected.halfEdgeId]).not.toBe(keep)
  expect(projected.points[projected.corners[selected.halfEdgeId]]).toEqual(uv[selected.halfEdgeId])
  expect(projected.corners[shared.halfEdgeId]).toBe(keep)
  expect(projected.points[keep]).toEqual(points[keep])
})

it('disconnects a projected box face boundary even when UV coordinates stay coincident', () => {
  const box = newPrimitive('box', 'boxA'), mesh = primitiveMeshSnapshot(box.geometry)
  const source = primitiveUvSource(box, mesh), channel = source.channels[0]
  const faces = primitiveUvProjectionFaces(mesh)
  const topology = buildUvTopology(faces, channel, corner => uvCornerPointId(channel, corner))
  const edge = Array.from(topology.edges.values()).find(edge => edge.uses.length === 2)!
  const [inside, outside] = edge.uses
  const coincident = { [inside.from.id]: inside.from.uv, [outside.to.id]: inside.from.uv,
    [inside.to.id]: inside.to.uv, [outside.from.id]: inside.to.uv }
  const groups = [[inside.from.id, outside.to.id], [inside.to.id, outside.from.id]]
  const welded = projectPrimitiveUv(box, source, channel.id, coincident, [], undefined, { groups, closeEdges: [edge.id] })
  const joined = welded.uv!.channels[0]
  const graph = buildUvTopology(faces, joined, corner => uvCornerPointId(joined, corner))
  const selected = graph.faces.get(inside.faceId)!
  const projected = Object.fromEntries(selected.corners.map(corner => [corner.id, corner.uv]))
  const cuts = uvProjectionBoundaryCuts(graph, new Set([selected.id]))
  const result = projectPrimitiveUv(welded, welded.uv!, channel.id, projected, cuts, undefined, undefined, { detach: 'boundary' })
  const split = result.uv!.channels[0]
  expect(split.cuts).toContain(edge.id)
  expect(split.corners[inside.from.id]).not.toBe(split.corners[outside.to.id])
  expect(split.points[split.corners[inside.from.id]]).toEqual(split.points[split.corners[outside.to.id]])
  expect(split.corners[outside.to.id]).toBe(joined.corners[outside.to.id])
  expect(result.geometry).toBe(welded.geometry)
})


it('welds native corner ownership, keeps it through a projected group edit and can cut it again', () => {
  const object = newPrimitive('box', 'boxA'), mesh = primitiveMeshSnapshot(object.geometry)
  const source = primitiveUvSource(object, mesh), channel = source.channels[0]
  const faces = primitiveUvProjectionFaces(mesh)
  const topology = buildUvTopology(faces, channel, corner => uvCornerPointId(channel, corner))
  const edge = Array.from(topology.edges.values()).find(edge => edge.uses.length === 2)!
  const [a, b] = edge.uses
  const groups = [[a.from.id, b.to.id], [a.to.id, b.from.id]]
  const joined = projectPrimitiveUv(object, source, channel.id, {
    [a.from.id]: a.from.uv, [b.to.id]: a.from.uv, [a.to.id]: a.to.uv, [b.from.id]: a.to.uv,
  }, [], undefined, { groups, closeEdges: [edge.id] })
  const welded = joined.uv!.channels[0], owner = welded.corners[a.from.id]
  expect(welded.corners[b.to.id]).toBe(owner)
  expect(Object.keys(welded.points)).toHaveLength(Object.keys(channel.points).length - 2)
  const moved = projectPrimitiveUv(joined, joined.uv!, channel.id, { [a.from.id]: [.2, .3], [b.to.id]: [.2, .3] })
  const current = moved.uv!.channels[0]
  expect(current.corners[b.to.id]).toBe(owner)
  const graph = buildUvTopology(faces, current, corner => uvCornerPointId(current, corner))
  const cut = editPrimitiveUvEdges(moved, moved.uv!, channel.id, 'cut', [edge.id], uvCutCorners(graph, [edge.id])).uv!.channels[0]
  expect(cut.corners[b.to.id]).not.toBe(owner)
  expect(cut.points[cut.corners[b.to.id]]).toEqual(cut.points[owner])
})
