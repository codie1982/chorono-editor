import { Vector3 } from 'three'
import type { ModelVector } from '../../content/types'
import type { MeshFace, MeshVertex } from '../poly/meshSnapshot'
import type { PolyStage } from '../stack/polyStackSource'
import { meshConnectivity } from '../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { meshFaceAreaVector } from '../poly/meshTriangulation'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { meshUvSource } from '../../uv/meshUvSource'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { assertMeshSelfIntersectionFree } from '../poly/extrudeCollision'
export interface SurfaceCorner { readonly vertex: string; readonly uv: readonly [number, number] }
/** Job-owned bounded curve→mesh conversion. Semantic roles allocate stable
 * numeric IDs in a stage namespace. No renderer/source mutation. Each UV channel
 * gets the generated charts; preceding mesh UV is not a curve source. Protected
 * preceding pins/pack groups or multiple face materials require explicit bake.
 * Final stage overrides remain applied by PolyModifier after this conversion. */
export class SplineSurfaceBuilder {
  private readonly positions = new Map<string, ModelVector>()
  private readonly polygons: { role: string; corners: readonly SurfaceCorner[] }[] = []
  constructor(private readonly stageId: string) {}
  /** Register one semantic vertex role once; repeated roles must coincide. */
  vertex(role: string, p: ModelVector): string {
    const old = this.positions.get(role)
    if (old && Math.hypot(old.x - p.x, old.y - p.y, old.z - p.z) > 1e-9) throw new Error('Spline vertex role has incompatible positions.')
    if (!old) this.positions.set(role, { x: p.x, y: p.y, z: p.z })
    if (this.positions.size > 8192) throw new Error('Spline vertex budget exceeded.')
    return role
  }
  /** Admit triangle/quad/ngon; consecutive axis duplicates collapse explicitly. */
  face(role: string, corners: readonly SurfaceCorner[]): void {
    const loop = corners.filter((c, i) => c.vertex !== corners[(i + corners.length - 1) % corners.length].vertex)
    if (loop.length < 3) return
    if (this.polygons.length >= 8192 || loop.length > 256) throw new Error('Spline face budget exceeded.')
    this.polygons.push({ role, corners: loop })
  }
  /** Validate full topology, collision and generated channels before returning.
   * No mask is carried across a replacing generator (all output vertices selected). */
  finish(input: PolyStage): PolyStage {
    if (input.uv.channels.some(c => Object.keys(c.pins ?? {}).length || c.packing?.groups?.length) || new Set(Object.values(input.faceSlots)).size > 1) throw new Error('Spline generator replaces input topology; move protected UV/material edits after it or bake explicitly.')
    if (this.polygons.reduce((n, f) => n + f.corners.length, 0) > 32768) throw new Error('Spline corner budget exceeded.')
    const allocate = (prefix: string, roles: string[]) => generatedPolyIds('spline-surface-v1', this.stageId, prefix, roles, [])
    const vertexIds = allocate('v', Array.from(this.positions.keys())), faceIds = allocate('f', this.polygons.map(f => f.role)), cornerIds = allocate('h', this.polygons.flatMap(f => f.corners.map((_, i) => `${f.role}:${i}`)))
    const used = new Set(this.polygons.flatMap(f => f.corners.map(c => c.vertex)))
    const vertices: MeshVertex[] = Array.from(this.positions).filter(([role]) => used.has(role)).map(([role, position]) => ({ id: vertexIds.get(role)!, position }))
    const faces: MeshFace[] = this.polygons.map(f => {
      const n = meshFaceAreaVector(f.corners.map(c => this.positions.get(c.vertex)!)), normal = new Vector3(n.x, n.y, n.z)
      if (normal.length() < 1e-12) throw new Error('Spline produced a degenerate face.')
      normal.normalize()
      const corners = f.corners.map((c, i) => ({ vertexId: vertexIds.get(c.vertex)!, halfEdgeId: cornerIds.get(`${f.role}:${i}`)!, uv: [c.uv[0], 1 - c.uv[1]] as const, normal: { x: normal.x, y: normal.y, z: normal.z } }))
      return { id: faceIds.get(f.role)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
    })
    const pairs = Array.from(new Set(faces.flatMap(f => f.corners.map((c, i) => JSON.stringify([c.vertexId, f.corners[(i + 1) % f.corners.length].vertexId].sort())))))
    const edgeIds = allocate('e', pairs)
    const mesh = { ...input.mesh, ...meshConnectivity(vertices, faces, pairs.map(pair => ({ id: edgeIds.get(pair)!, vertices: JSON.parse(pair) as [string, string], halfEdgeIds: [] }))) }
    meshSnapshotToEditableSource(mesh); assertMeshSelfIntersectionFree(mesh, 1e-8, 'Spline')
    const chart = meshUvSource(mesh).channels[0]
    const uv = { version: 1 as const, channels: input.uv.channels.map(channel => ({ id: channel.id, name: channel.name, set: channel.set, points: structuredClone(chart.points), corners: { ...chart.corners } })) }
    assertPrimitiveUvSource(uv, mesh)
    const slot = Object.values(input.faceSlots)[0]
    return { mesh, uv, faceSlots: slot ? Object.fromEntries(faces.map(f => [f.id, slot])) : {}, mask: null }
  }
}
