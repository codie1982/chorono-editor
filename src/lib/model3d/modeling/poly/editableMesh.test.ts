import { describe, expect, it } from 'vitest'
import { Mesh, MeshBasicMaterial, OrthographicCamera } from 'three'
import { newPrimitive, addPrimitive } from './primitiveSource'
import { convertPrimitiveToEditable } from './convertEditableMesh'
import { editableMeshSnapshot, objectMeshSnapshot, type EditableMeshSource } from './editableMesh'
import { meshBorderEdges, meshElements, primitiveMeshSnapshot } from './meshSnapshot'
import { topologyFingerprint } from '../stack/contracts'
import { triangulateMesh } from './meshTriangulation'
import { primitiveRenderGeometry } from './PrimitiveRenderGeometry'
import { PrimitivePolyView } from './PrimitivePolyView'
import { primitiveUvSource, editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { emptyScene } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { ModelClipDraft, modelClipCommand } from '../../../editor/detail/ModelClipDraft'
import { expandPolySelection } from './editSelection'
import { webPlaybackRequirements, assertPlaybackCompatibility } from '../../../player/PlaybackCompatibility'
import { nativeTextureTopology } from '../../render/modelTextureFaceSource'
import { PrimitiveScene } from './PrimitiveScene'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
function source() {
  return addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'box')
}
function convert(data = source()) {
  return convertPrimitiveToEditable(data, 'box', topologyFingerprint(objectMeshSnapshot(data.modeling!.objects[0])))
}
/** Concave L face in XY, with stable non-generator names and +Z normals. */
function concave(): EditableMeshSource {
  const points = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]
  const vertices = points.map(([x, y], i) => ({ id: `point${i}`, position: { x, y, z: 0 } }))
  return { version: 1, topologyRevision: 0, positionRevision: 0, attributeRevision: 0, vertices,
    faces: [{ id: 'plate', outerHalfEdgeId: 'corner0', corners: vertices.map((vertex, i) => ({ halfEdgeId: `corner${i}`, vertexId: vertex.id,
      uv: points[i] as [number, number], normal: { x: 0, y: 0, z: 1 } })) }],
    edges: vertices.map((vertex, i) => ({ id: `side${i}`, vertices: [vertex.id, vertices[(i + 1) % vertices.length].id] })) }
}

describe('Q1-A/B editable source and picking', () => {
  it('converts without changing IDs, all four UV sets, render positions or the input', () => {
    let data = source(), object = data.modeling!.objects[0]
    let uv = primitiveUvSource(object, objectMeshSnapshot(object))
    for (let i = 1; i < 4; i++) uv = editPrimitiveUv(object, uv, { kind: 'duplicate', channelId: 'uv_default', id: `uv_copy${i}` }).object.uv!
    data = { ...data, modeling: { ...data.modeling!, objects: [{ ...object, uv }] } }
    const before = JSON.stringify(data), next = convert(data)
    object = next.modeling!.objects[0]
    const mesh = objectMeshSnapshot(object)
    expect([mesh.vertices.length, mesh.edges.length, mesh.faces.length]).toEqual([8, 12, 6])
    expect(meshBorderEdges(mesh)).toHaveLength(0)
    expect(mesh.faces).toEqual(primitiveMeshSnapshot(object.geometry).faces)
    expect(nativeTextureTopology(mesh)).toBe(nativeTextureTopology(primitiveMeshSnapshot(object.geometry)))
    const features = webPlaybackRequirements({ layers: [{ ...newModelLayer('m'), model3d: next }] })
    expect(features.features).toContain('editable-poly-3d')
    expect(() => assertPlaybackCompatibility({ playbackRequirements: features })).toThrow('editable-poly-3d')
    expect(next.version).toBe(5)
    expect(next.modeling!.version).toBe(2)
    expect(object.uv).toEqual(uv)
    expect(JSON.stringify(data)).toBe(before)
    expect(convert(next)).toBe(next)
    validateModel(next)
    expect(() => validateModel({ ...next, version: 4 })).toThrow('version 5')
    expect(() => convertPrimitiveToEditable(data, 'box', 'stale')).toThrow('changed')
    const scene = new PrimitiveScene()
    scene.configure(next.modeling, false)
    expect(scene.getNode('box')!.geometry.getAttribute('uv3').count).toBe(36)
    scene.dispose()
  })

  it.each(['box', 'sphere', 'cylinder', 'cone', 'plane'] as const)('preserves %s positions and float-precision UVs on conversion', kind => {
    const data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, kind, 'box')
    const original = objectMeshSnapshot(data.modeling!.objects[0])
    const converted = convert(data).modeling!.objects[0]
    const a = primitiveRenderGeometry(original), b = primitiveRenderGeometry(objectMeshSnapshot(converted), converted.uv, true)
    expect(Array.from(b.getAttribute('position').array)).toEqual(Array.from(a.getAttribute('position').array))
    expect(Math.max(...Array.from(b.getAttribute('uv').array, (value, i) => Math.abs(value - a.getAttribute('uv').array[i])))).toBeLessThan(1e-7)
    expect(meshBorderEdges(objectMeshSnapshot(converted)).length).toBe(kind === 'plane' ? 4 : 0)
    a.dispose(); b.dispose()
  })

  it('retains the new source through private/main history, portable load and clone', () => {
    const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: source() }],
      assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const draft = new ModelClipDraft(scene, scene.layers[0])
    draft.registerInventory('asset', inventory)
    const command = modelClipCommand(draft, 'Convert', value => ({ ...value, layers: [{ ...value.layers[0], model3d: convert(value.layers[0].model3d!) }] }))
    const next = command.execute(draft.initial)
    expect(draft.model(next).version).toBe(5)
    expect(command.undo(next)).toEqual(draft.initial)
    const saved = { ...scene, layers: [{ ...scene.layers[0], model3d: draft.model(next) }] }
    const loaded = parseSceneJson(JSON.stringify(saved), true)
    expect(JSON.stringify(loaded.layers[0].model3d)).toBe(JSON.stringify(saved.layers[0].model3d))
    const clone = cloneSingleLayer(loaded.layers[0]).clonedLayer
    expect(clone.model3d).toEqual(loaded.layers[0].model3d)
    expect(clone.model3d).not.toBe(loaded.layers[0].model3d)
    expect(addPrimitive(saved.layers[0].model3d, inventory, 'plane', 'other').version).toBe(5)
  })

  it('triangulates a concave face without creating edit diagonals and picks the actual polygon', () => {
    const mesh = editableMeshSnapshot(concave()), triangles = triangulateMesh(mesh)
    expect(triangles).toHaveLength(4)
    expect(mesh.edges).toHaveLength(6)
    expect(expandPolySelection(mesh, 'element', 'plate')).toEqual(['plate'])
    expect(expandPolySelection(mesh, 'vertex', 'missing')).toEqual([])
    const geometry = primitiveRenderGeometry(mesh, undefined, true), object = new Mesh(geometry, new MeshBasicMaterial())
    const camera = new OrthographicCamera(-.5, 2.5, 2.5, -.5, .01, 100)
    camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
    const view = new PrimitivePolyView(object, camera, mesh, 300, 300)
    expect(view.pick('polygon', 100, 200)).toBe('plate')
    expect(view.pick('polygon', 200, 100)).toBeNull()
    expect(geometry.userData.choronoCornerIds).toHaveLength(12)
    geometry.dispose()
  })

  it('diagnoses wire, duplicate, reversed, degenerate, bow-tie and non-manifold topology atomically', () => {
    const valid = convert().modeling!.objects[0].editableMesh!
    const wire = { ...valid, vertices: [...valid.vertices, { id: 'wire', position: { x: 4, y: 0, z: 0 } }] }
    expect(() => editableMeshSnapshot(wire)).toThrow(/wire/)
    expect(() => editableMeshSnapshot({ ...valid, faces: [...valid.faces, { ...valid.faces[0], id: 'duplicate' }] })).toThrow()
    expect(() => editableMeshSnapshot({ ...valid, faces: valid.faces.map((face, i) => i ? face : { ...face, outerHalfEdgeId: face.corners.at(-1)!.halfEdgeId, corners: [...face.corners].reverse() }) })).toThrow()
    const thirdFace = { ...valid.faces[0], id: 'junction', outerHalfEdgeId: 'junction0',
      corners: [valid.faces[0].corners[0], valid.faces[0].corners[1], valid.faces[1].corners[0]].map((corner, i) => ({ ...corner, halfEdgeId: `junction${i}` })) }
    expect(() => editableMeshSnapshot({ ...valid, faces: [...valid.faces, thirdFace] })).toThrow('NON_MANIFOLD')
    const otherId = (id: string) => id === 'v0' ? id : `other${id}`
    const bowTie: EditableMeshSource = { ...valid,
      vertices: [...valid.vertices, ...valid.vertices.filter(vertex => vertex.id !== 'v0').map(vertex => ({ ...vertex, id: otherId(vertex.id) }))],
      faces: [...valid.faces, ...valid.faces.map(face => ({ ...face, id: `other${face.id}`, outerHalfEdgeId: `other${face.outerHalfEdgeId}`,
        corners: face.corners.map(corner => ({ ...corner, halfEdgeId: `other${corner.halfEdgeId}`, vertexId: otherId(corner.vertexId) })) }))],
      edges: [...valid.edges, ...valid.edges.map(edge => ({ ...edge, id: `other${edge.id}`, vertices: edge.vertices.map(otherId) as [string, string] }))] }
    expect(() => editableMeshSnapshot(bowTie)).toThrow('NON_MANIFOLD')
    const collapsed = { ...valid, vertices: valid.vertices.map(vertex => ({ ...vertex, position: { x: 0, y: 0, z: 0 } })) }
    expect(() => editableMeshSnapshot(collapsed)).toThrow(/DEGENERATE/)
    const open = { ...valid, faces: valid.faces.slice(1), edges: valid.edges }
    const mesh = editableMeshSnapshot(open)
    expect(meshBorderEdges(mesh)).toHaveLength(4)
    expect(meshElements(mesh)).toHaveLength(1)
    expect(expandPolySelection(mesh, 'border', meshBorderEdges(mesh)[0].id)).toHaveLength(4)
    const crossing = concave()
    const bad = { ...crossing, vertices: crossing.vertices.map((vertex, i) => i === 1 ? { ...vertex, position: { x: -1, y: 2, z: 0 } } : vertex) }
    expect(() => editableMeshSnapshot(bad)).toThrow()
  })

  it('keeps stable topology and reciprocal connectivity across 1000 seeded position snapshots', () => {
    const source = convert().modeling!.objects[0].editableMesh!, fingerprint = topologyFingerprint(editableMeshSnapshot(source))
    let seed = 6317
    for (let i = 0; i < 1000; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const scale = .01 + seed / 0xffffffff * 10
      const mesh = editableMeshSnapshot({ ...source, positionRevision: i,
        vertices: source.vertices.map(vertex => ({ ...vertex, position: { x: vertex.position.x * scale, y: vertex.position.y * scale, z: vertex.position.z * scale } })) })
      expect(topologyFingerprint(mesh)).toBe(fingerprint)
      const halves = new Map(mesh.halfEdges.map(half => [half.id, half]))
      expect(mesh.halfEdges.every(half => halves.get(half.twinId!)?.twinId === half.id && halves.get(half.nextId)?.prevId === half.id)).toBe(true)
    }
  })

  it('depth tests hidden vertices and edges, with an explicit X-ray path', () => {
    const box = newPrimitive('box', 'box'), mesh = objectMeshSnapshot(box)
    const object = new Mesh(primitiveRenderGeometry(mesh), new MeshBasicMaterial())
    const camera = new OrthographicCamera(-2, 2, 2, -2, .01, 100)
    camera.position.set(0, 0, 3); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
    const normal = new PrimitivePolyView(object, camera, mesh, 400, 400)
    const xray = new PrimitivePolyView(object, camera, mesh, 400, 400, true)
    const point = normal.project().vertices.v2
    expect(normal.project().visibleVertices).not.toContain('v2')
    expect(xray.project().visibleVertices).toContain('v2')
    expect(normal.pick('vertex', point.x, point.y)).toBe('v6')
    expect(xray.pick('vertex', point.x, point.y)).toBe('v2')
    expect(normal.pick('edge', 200, 150)).toBe('e2')
    expect(normal.pick('edge', 200, 200)).toBeNull()
    object.geometry.dispose()
  })
})
