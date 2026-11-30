import { describe, expect, it } from 'vitest'
import { expandEdgeSelection } from './edgeSelection'
import { moveVertices } from './moveVertices'
import { primitiveMeshSnapshot } from './meshSnapshot'
import { targetWeld } from './targetWeld'
import { dissolveEdge } from './dissolveEdge'
import { insetFace } from './insetFace'
import { meshConnectivity } from './meshConnectivity'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import { meshBorderEdges, type MeshFace } from './meshSnapshot'
import { meshUvSource } from '../../uv/meshUvSource'
import { uvEdgeId } from '../../uv/uvTopology'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import type { PolyStage } from '../stack/polyStackSource'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { topologyFingerprint } from '../stack/contracts'

/** Local-XZ planar fixture with global affine UVs on every face, including
 * distinct point ownership at coincident corners. Logical edges are numeric. */
function surface(points: readonly (readonly [number, number])[], loops: readonly (readonly number[])[]): PolyStage {
  const vertices = points.map(([x, z], i) => ({ id: `v${i}`, position: { x, y: 0, z } }))
  let cornerId = 0
  const faces: MeshFace[] = loops.map((loop, i) => {
    const area = meshFaceAreaVector(loop.map(index => vertices[index].position)), length = Math.hypot(area.x, area.y, area.z), normal = { x: area.x / length, y: area.y / length, z: area.z / length }
    const corners = loop.map(index => ({ halfEdgeId: `h${cornerId++}`, vertexId: `v${index}`, normal, uv: [points[index][0], 1 - points[index][1]] as const }))
    return { id: `f${i}`, outerHalfEdgeId: corners[0].halfEdgeId, corners }
  })
  const mesh = meshConnectivity(vertices, faces, [], i => `e${i}`)
  meshSnapshotToEditableSource(mesh)
  return { mesh, uv: meshUvSource(mesh), faceSlots: {}, mask: null }
}
const quad = () => surface([[-2, -1], [2, -1], [2, 1], [-2, 1]], [[0, 1, 2, 3]])
const pair = () => surface([[-2, -1], [0, -1], [2, -1], [-2, 1], [0, 1], [2, 1]], [[0, 3, 4, 1], [1, 4, 5, 2]])
const interior = (s: PolyStage) => s.mesh.edges.find(edge => edge.halfEdgeIds.length === 2)!
const secondChannel = (input: PolyStage): PolyStage => ({ ...input, uv: { ...input.uv, channels: [...input.uv.channels, { ...structuredClone(input.uv.channels[0]), id: 'uv_second', name: 'UV1', set: 1 }] } })

describe('Q1-D Target Weld / Dissolve / Inset kernels', () => {
  it('Target Weld keeps the exact target ID/coordinate, separate seam UVs and survivor mask, without mutating source', () => {
    const initial = secondChannel(quad()), input = { ...initial, mask: ['v0'], faceSlots: { f0: 'slot' } }, before = JSON.stringify(input), target = input.mesh.vertices[1]
    const result = targetWeld(input, 'v0', 'v1')
    expect(result.mesh.vertices).toHaveLength(3); expect(result.mesh.faces[0].corners).toHaveLength(3)
    expect(result.mesh.vertices.find(vertex => vertex.id === 'v1')!.position).toEqual(target.position)
    expect(result.mesh.vertices.some(vertex => vertex.id === 'v0')).toBe(false)
    expect(result.mask).toEqual(['v1']); expect(result.faceSlots).toEqual({ f0: 'slot' })
    assertPrimitiveUvSource(result.uv, result.mesh)
    expect(JSON.stringify(input)).toBe(before); expect(targetWeld(input, 'v1', 'v1')).toBe(input)
    const channel = input.uv.channels[0], pinned = { ...input, uv: { ...input.uv, channels: [{ ...channel, pins: { h0: { uv: channel.points[channel.corners.h0] } } }] } }
    expect(() => targetWeld(pinned, 'v0', 'v1')).toThrow('Unpin')
    expect(() => targetWeld(input, 'v0', 'v2')).toThrow('opposite')
  })

  it('dissolves two coplanar quads into one valid six-corner polygon while preserving affine UVs and logical boundary IDs', () => {
    const input = secondChannel(pair()), edge = interior(input), before = JSON.stringify(input), result = dissolveEdge(input, edge.id)
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([6, 6, 1])
    expect(result.mesh.faces[0].id).toBe('f0'); expect(result.mesh.faces[0].corners).toHaveLength(6)
    expect(meshBorderEdges(result.mesh)).toHaveLength(6); expect(triangulateMesh(result.mesh)).toHaveLength(4)
    for (const channel of result.uv.channels) for (const corner of result.mesh.faces[0].corners) {
      const p = result.mesh.vertices.find(vertex => vertex.id === corner.vertexId)!.position
      expect(channel.points[channel.corners[corner.halfEdgeId]]).toEqual([p.x, p.z])
    }
    assertPrimitiveUvSource(result.uv, result.mesh); expect(JSON.stringify(input)).toBe(before)
  })

  it('protects UV seam/cut, material, pins and pack targets during Dissolve and refuses boundaries', () => {
    const input = pair(), edge = interior(input), channel = input.uv.channels[0]
    expect(() => dissolveEdge({ ...input, faceSlots: { f0: 'a', f1: 'b' } }, edge.id)).toThrow('material')
    for (const field of ['seams', 'cuts'] as const) expect(() => dissolveEdge({ ...input, uv: { ...input.uv, channels: [{ ...channel, [field]: [uvEdgeId(...edge.vertices)] }] } }, edge.id)).toThrow('UV seam')
    const lost = edge.halfEdgeIds[0]
    expect(() => dissolveEdge({ ...input, uv: { ...input.uv, channels: [{ ...channel, pins: { [lost]: { uv: channel.points[channel.corners[lost]] } } }] } }, edge.id)).toThrow('Unpin')
    expect(() => dissolveEdge({ ...input, uv: { ...input.uv, channels: [{ ...channel, packing: { version: 1, tiles: {}, rules: [{ faces: ['f1'], policy: { rotation: true } }] } }] } }, edge.id)).toThrow('packing')
    expect(() => dissolveEdge(input, input.mesh.edges.find(edge => edge.halfEdgeIds.length === 1)!.id)).toThrow('interior')
  })

  it('creates equal-width 3.8×1.8 inset cap in a4×2 rectangle, keeping the outer boundary, two UV fields and parent material/mask', () => {
    const input = { ...secondChannel(quad()), mask: ['v0'], faceSlots: { f0: 'slot' } }, before = JSON.stringify(input), result = insetFace(input, 'f0', .1, 'inset')
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([8, 12, 5])
    expect(meshBorderEdges(result.mesh)).toHaveLength(4)
    const cap = result.mesh.faces.find(face => face.id === 'f0')!, points = cap.corners.map(corner => result.mesh.vertices.find(vertex => vertex.id === corner.vertexId)!.position)
    expect(Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x))).toBeCloseTo(3.8, 12)
    expect(Math.max(...points.map(p => p.z)) - Math.min(...points.map(p => p.z))).toBeCloseTo(1.8, 12)
    for (const channel of result.uv.channels) for (const corner of cap.corners) {
      const p = result.mesh.vertices.find(vertex => vertex.id === corner.vertexId)!.position, uv = channel.points[channel.corners[corner.halfEdgeId]]
      expect(uv[0]).toBeCloseTo(p.x, 12); expect(uv[1]).toBeCloseTo(p.z, 12)
    }
    expect(Object.values(result.faceSlots)).toEqual(Array(5).fill('slot')); expect(result.mask).toHaveLength(2)
    expect(topologyFingerprint(result.mesh)).toBe(topologyFingerprint(insetFace(input, 'f0', .2, 'inset').mesh))
    expect(insetFace(input, 'f0', 0, 'inset')).toBe(input); expect(JSON.stringify(input)).toBe(before)
  })

  it('supports a small concave L inset and explicitly rejects the first collapse/split and invalid distances', () => {
    const input = surface([[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]], [[0, 1, 2, 3, 4, 5]])
    const result = insetFace(input, 'f0', .1, 'inset')
    expect(result.mesh.faces).toHaveLength(7); expect(meshBorderEdges(result.mesh)).toHaveLength(6)
    meshSnapshotToEditableSource(result.mesh); assertPrimitiveUvSource(result.uv, result.mesh)
    expect(() => insetFace(input, 'f0', .6, 'inset')).toThrow()
    for (const d of [-1, NaN, 1001]) expect(() => insetFace(input, 'f0', d, 'inset')).toThrow()
    expect(() => insetFace(input, 'missing', .1, 'inset')).toThrow('Needs Rebind')
  })
})


describe('Edit Mesh component transforms and edge selection', () => {
  it('translates a shared vertex once and keeps logical topology and UV ownership', () => {
    const input = secondChannel(pair()), before = JSON.stringify(input), p = input.mesh.vertices[1].position
    const result = moveVertices(input, ['v1'], [{ x: .2, y: .5, z: 0 }])
    expect(result.mesh.vertices.find(vertex => vertex.id === 'v1')?.position).toEqual({ x: p.x + .2, y: .5, z: p.z })
    expect(result.mesh.vertices.find(vertex => vertex.id === 'v2')?.position).toEqual(input.mesh.vertices[2].position)
    expect(result.uv).toBe(input.uv)
    expect(topologyFingerprint(result.mesh)).toBe(topologyFingerprint(input.mesh))
    expect(result.mesh.faces.every(face => face.corners.every(corner => Number.isFinite(corner.normal.y)))).toBe(true)
    expect(JSON.stringify(input)).toBe(before)
  })

  it('traverses quad rings, stops loops at poles and matches parallel box edges', () => {
    const mesh = primitiveMeshSnapshot({ kind: 'box', width: 1, depth: 1, height: 1 })
    const seed = mesh.edges[0].id
    expect(expandEdgeSelection(mesh, [seed], 'ring')).toHaveLength(4)
    expect(expandEdgeSelection(mesh, [seed], 'loop')).toEqual([seed])
    expect(expandEdgeSelection(mesh, [seed], 'parallel')).toHaveLength(4)
    const sphere = primitiveMeshSnapshot({ kind: 'sphere', radius: 1 })
    const positions = new Map(sphere.vertices.map(v => [v.id, v.position]))
    const latitude = sphere.edges.find(edge => edge.vertices.every(id => Math.abs(positions.get(id)!.y) < 1e-12))!
    expect(expandEdgeSelection(sphere, [latitude.id], 'loop')).toHaveLength(24)
  })
})
