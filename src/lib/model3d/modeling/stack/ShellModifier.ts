import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import type { MeshFace } from '../poly/meshSnapshot'
import { meshBoundaryLoops } from '../poly/meshBoundaryLoops'
import { meshConnectivity } from '../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { meshFaceAreaVector } from '../poly/meshTriangulation'
import { assertMeshSelfIntersectionFree } from '../poly/extrudeCollision'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { generatedPolyIds } from './generatedPolyIds'
import { duplicateReversedUvSource } from './duplicatedUvSource'
import { shellOffsets } from './shell/shellOffsets'
import { shellRimUv } from './shell/shellRimUv'
import { assertShellOrientation } from './shell/shellOrientation'

export const defaultShellSettings = { inner: .05, outer: .05, mode: 'even', rim: true, miterLimit: 4 } as const

/** M05 object-local Shell. Retains an outward offset surface, adds a reversed
 * inward surface and optionally bridges every open boundary with one quad per
 * edge. Even mode fits incident plane offsets; Normal mode uses mean normals.
 * Zero thickness is identity. Source normals/UV/materials transfer to surfaces;
 * rims get flat normals, independent arclength UVs and parent face material.
 * Geometry masks inherit parent membership without filtering the shell.
 * All count, position, miter, topology, volume and self-intersection checks
 * complete before publication. No hidden weld, capped miter or collision repair. */
export class ShellModifier extends PolyModifier {
  readonly descriptor = { type: 'shell', label: 'Shell', category: 'Modeling', fields: [
    { key: 'inner', label: 'Inner', kind: 'number', unit: 'm', min: 0, max: 1000, step: .01 },
    { key: 'outer', label: 'Outer', kind: 'number', unit: 'm', min: 0, max: 1000, step: .01 },
    { key: 'mode', label: 'Thickness', kind: 'select', options: [{ value: 'even', label: 'Even thickness' }, { value: 'normal', label: 'Normal offset' }] },
    { key: 'rim', label: 'Close open boundaries', kind: 'boolean' },
    { key: 'miterLimit', label: 'Miter limit', kind: 'number', min: 1, max: 20, step: .5 },
  ], addable: true } as const

  validate(): void {
    const { inner, outer, mode, rim, miterLimit } = this.settings
    if (Object.keys(this.settings).sort().join(',') !== 'inner,miterLimit,mode,outer,rim' || [inner, outer].some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000)
      || mode !== 'even' && mode !== 'normal' || typeof rim !== 'boolean' || typeof miterLimit !== 'number' || !Number.isFinite(miterLimit) || miterLimit < 1 || miterLimit > 20) throw new Error('Shell requires finite inner/outer thickness 0–1000 m, a thickness mode, rim and miter limit 1–20.')
  }

  protected evaluate(input: PolyStage): PolyStage {
    const inner = this.settings.inner as number, outer = this.settings.outer as number, source = input.mesh
    if (!inner && !outer) return input
    const loops = this.settings.rim ? meshBoundaryLoops(source) : [], boundary = loops.flat(), borderVertices = Array.from(new Set(boundary.map(half => half.from)))
    const triangles = source.faces.reduce((sum, face) => sum + face.corners.length - 2, 0) * 2 + boundary.length * 2
    if (source.vertices.length * 2 > 8192 || source.faces.length * 2 + boundary.length > 8192 || source.halfEdges.length * 2 + boundary.length * 4 > 32768
      || source.faces.reduce((sum, face) => sum + face.corners.length ** 2, 0) * 2 + boundary.length * 16 > 2_000_000
      || triangles * (triangles - 1) / 2 > 2_000_000) throw new Error('Shell exceeds the editable mesh or collision budget.')
    const allocate = (prefix: string, roles: readonly string[], reserved: readonly string[]) => generatedPolyIds('poly-shell-ids-v1', this.id, prefix, roles, reserved)
    const verticesId = allocate('v', source.vertices.map(vertex => vertex.id), source.vertices.map(vertex => vertex.id))
    const facesId = allocate('f', [...source.faces.map(face => `inner:${face.id}`), ...boundary.map(half => `rim:${half.id}`)], source.faces.map(face => face.id))
    const cornersId = allocate('h', [...source.halfEdges.map(half => `inner:${half.id}`), ...boundary.flatMap(half => [0, 1, 2, 3].map(i => `rim:${half.id}:${i}`))], source.halfEdges.map(half => half.id))
    const edgesId = allocate('e', [...source.edges.map(edge => `inner:${edge.id}`), ...borderVertices.map(id => `bridge:${id}`)], source.edges.map(edge => edge.id))
    const ids = { vertices: verticesId, faces: new Map(source.faces.map(face => [face.id, facesId.get(`inner:${face.id}`)!])),
      corners: new Map(source.halfEdges.map(half => [half.id, cornersId.get(`inner:${half.id}`)!])), edges: new Map(source.edges.map(edge => [edge.id, edgesId.get(`inner:${edge.id}`)!])) }
    const offsets = shellOffsets(source, this.settings.mode as 'normal' | 'even', this.settings.miterLimit as number)
    const move = (vertex: typeof source.vertices[number], distance: number) => { const d = offsets.get(vertex.id)!; return { x: vertex.position.x + distance * d.x, y: vertex.position.y + distance * d.y, z: vertex.position.z + distance * d.z } }
    const vertices = [...source.vertices.map(vertex => ({ id: vertex.id, position: move(vertex, outer) })), ...source.vertices.map(vertex => ({ id: verticesId.get(vertex.id)!, position: move(vertex, -inner) }))]
    const faces: MeshFace[] = [...source.faces, ...source.faces.map(face => {
      const corners = face.corners.map(corner => ({ ...corner, vertexId: verticesId.get(corner.vertexId)!, halfEdgeId: ids.corners.get(corner.halfEdgeId)!, normal: { x: -corner.normal.x, y: -corner.normal.y, z: -corner.normal.z } })).reverse()
      return { id: ids.faces.get(face.id)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
    })]
    const positions = new Map(vertices.map(vertex => [vertex.id, vertex.position])), rims = new Map<string, MeshFace>()
    for (const half of boundary) {
      const members = [half.to, half.from, verticesId.get(half.from)!, verticesId.get(half.to)!]
      const area = meshFaceAreaVector(members.map(id => positions.get(id)!)), length = Math.hypot(area.x, area.y, area.z)
      const corners = members.map((vertexId, i) => ({ vertexId, halfEdgeId: cornersId.get(`rim:${half.id}:${i}`)!, normal: { x: area.x / length, y: area.y / length, z: area.z / length }, uv: [i === 0 || i === 3 ? 1 : 0, i < 2 ? 0 : 1] as const }))
      const face = { id: facesId.get(`rim:${half.id}`)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
      rims.set(half.id, face); faces.push(face)
    }
    const retained = [...source.edges, ...source.edges.map(edge => ({ id: ids.edges.get(edge.id)!, vertices: edge.vertices.map(id => verticesId.get(id)!) as [string, string], halfEdgeIds: [] })),
      ...borderVertices.map(id => ({ id: edgesId.get(`bridge:${id}`)!, vertices: [id, verticesId.get(id)!] as [string, string], halfEdgeIds: [] }))]
    const mesh = { ...source, ...meshConnectivity(vertices, faces, retained) }
    meshSnapshotToEditableSource(mesh)
    const diameter = Math.max(...vertices.map(vertex => Math.hypot(vertex.position.x - vertices[0].position.x, vertex.position.y - vertices[0].position.y, vertex.position.z - vertices[0].position.z)))
    const epsilon = Math.max(1e-9, diameter * 1e-8)
    assertShellOrientation(source, mesh, ids.faces, epsilon)
    assertMeshSelfIntersectionFree(mesh, epsilon, 'Shell')
    const duplicated = duplicateReversedUvSource(input.uv, source, ids, this.id, 'poly-shell-uv-v1')
    const uv = shellRimUv(duplicated, source, loops, rims, verticesId, this.id)
    assertPrimitiveUvSource(uv, mesh)
    const faceSlots = { ...input.faceSlots }
    for (const [face, slot] of Object.entries(input.faceSlots)) faceSlots[ids.faces.get(face)!] = slot
    for (const half of boundary) if (input.faceSlots[half.faceId]) faceSlots[rims.get(half.id)!.id] = input.faceSlots[half.faceId]
    return { mesh, uv, faceSlots, mask: input.mask === null ? null : [...input.mask, ...input.mask.map(id => verticesId.get(id)!)] }
  }
}
