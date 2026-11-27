import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import '../../registry/bootstrap'
import { newModelLayer } from '../source/modelDefaults'
import { addPrimitive, newPrimitive } from '../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot } from '../modeling/poly/meshSnapshot'
import { primitiveRenderGeometry } from '../modeling/poly/PrimitiveRenderGeometry'
import { assertPrimitiveUvSource, editPrimitiveUv, primitiveUvProjectionFaces, primitiveUvSource, projectPrimitiveUv } from './primitiveUvChannels'
import { projectUvFaces } from './uvProjection'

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
