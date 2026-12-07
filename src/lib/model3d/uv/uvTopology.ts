import type { ModelUvChannel, UvPoint, UvWinding } from './modelUvChannels'
import type { ImportedUvChannel } from './importedUvChannels'
import { importedCornerPoint } from './importedUvCornerPatch'
import type { PrimitiveUvChannel } from './primitiveUvChannels'
import type { UvProjectionFace, UvPosition } from './uvProjection'

export type UvComponentMode = 'point' | 'edge' | 'face' | 'island'
export interface UvMeshCorner {
  readonly id: string
  readonly vertexId: string
  readonly position: UvPosition
}
export interface UvMeshFace extends UvProjectionFace { readonly corners: readonly UvMeshCorner[] }
export interface UvCorner extends UvMeshCorner { pointId: string; uv: UvPoint }
export interface UvEdgeUse { faceId: string; from: UvCorner; to: UvCorner }
export interface UvEdge { id: string; uses: readonly UvEdgeUse[] }
export interface UvFace { id: string; corners: readonly UvCorner[]; edges: readonly string[]; winding?: UvWinding }
export interface UvTopology {
  readonly faces: ReadonlyMap<string, UvFace>
  readonly points: ReadonlyMap<string, readonly string[]>
  readonly edges: ReadonlyMap<string, UvEdge>
  readonly islands: ReadonlyMap<string, readonly string[]>
  readonly faceIsland: ReadonlyMap<string, string>
  readonly seams: ReadonlySet<string>
  readonly cuts: ReadonlySet<string>
}

/** Canonical edge identity from decoded topology. Positions are never welded. */
export function uvEdgeId(a: string, b: string): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`
}

/** Resolve the portable UV handle for either a logical or decoded corner. */
export function uvCornerPointId(channel: ModelUvChannel, corner: UvMeshCorner): string {
  const override = (channel as PrimitiveUvChannel | ImportedUvChannel).corners?.[corner.id]
  if (typeof override === 'string') return override
  return importedCornerPoint(channel as ImportedUvChannel, corner.id) ?? `p${corner.vertexId.slice(1)}`
}

/** Build one channel's selection graph from stable geometry corners. A marked
 * seam carries intent only. Face adjacency follows coincident UV endpoints
 * across an oppositely wound manifold edge, except across explicit cuts.
 * A chart link never merges independently editable point IDs. */
export function buildUvTopology(mesh: readonly UvMeshFace[], channel: ModelUvChannel,
  pointFor: (corner: UvMeshCorner) => string): UvTopology {
  const faces = new Map<string, UvFace>(), points = new Map<string, string[]>()
  const edges = new Map<string, { id: string; uses: UvEdgeUse[] }>()
  const seams = new Set(channel.seams), cuts = new Set(channel.cuts)
  for (const face of mesh) {
    const corners = face.corners.map(corner => {
      const pointId = pointFor(corner)
      const uv = channel.points[pointId]
      if (!uv) throw new Error('A UV face corner has no coordinate.')
      const owners = points.get(pointId) ?? []
      if (!points.has(pointId)) points.set(pointId, owners)
      if (owners[owners.length - 1] !== face.id) owners.push(face.id)
      return { ...corner, pointId, uv }
    })
    const ids = corners.map((from, index) => {
      const to = corners[(index + 1) % corners.length]
      const id = uvEdgeId(from.vertexId, to.vertexId)
      const edge = edges.get(id) ?? { id, uses: [] }
      if (!edges.has(id)) edges.set(id, edge)
      edge.uses.push({ faceId: face.id, from, to })
      return id
    })
    faces.set(face.id, { id: face.id, corners, edges: ids, winding: channel.winding?.[face.id] })
  }
  const faceIsland = new Map<string, string>(), islands = new Map<string, string[]>()
  for (const seed of Array.from(faces.keys())) {
    if (faceIsland.has(seed)) continue
    const id = `i${seed.slice(1)}`, included = [seed]
    faceIsland.set(seed, id)
    for (let i = 0; i < included.length; i++) {
      for (const edgeId of faces.get(included[i])!.edges) {
        const edge = edges.get(edgeId)!
        if (cuts.has(edgeId) || !uvEdgeConnected(edge)) continue
        const next = edge.uses.find(use => use.faceId !== included[i])?.faceId
        if (!next || faceIsland.has(next)) continue
        faceIsland.set(next, id)
        included.push(next)
      }
    }
    islands.set(id, included)
  }
  return { faces, points, edges, islands, faceIsland, seams, cuts }
}

/** Detect continuous, oppositely wound UV edges using a 1e-7 UV tolerance. */
export function uvEdgeConnected({ uses }: UvEdge): boolean {
  if (uses.length !== 2) return false
  const [a, b] = uses
  const equal = ([u, v]: UvPoint, [x, y]: UvPoint) => Math.abs(u - x) <= 1e-7 && Math.abs(v - y) <= 1e-7
  return a.from.vertexId === b.to.vertexId && a.to.vertexId === b.from.vertexId
    && a.from.vertexId !== a.to.vertexId && equal(a.from.uv, b.to.uv) && equal(a.to.uv, b.from.uv)
}

/** Get supported component IDs for the active channel and mode. */
export function uvComponentIds(topology: UvTopology, mode: UvComponentMode): string[] {
  const groups = { point: topology.points, edge: topology.edges, face: topology.faces, island: topology.islands }
  return Array.from(groups[mode].keys())
}

/** Translate a component selection into the face scope for projection. */
export function uvComponentFaces(topology: UvTopology, mode: UvComponentMode, ids: readonly string[]): Set<string> {
  switch (mode) {
    case 'point': return new Set(ids.flatMap(id => topology.points.get(id) ?? []))
    case 'edge': return new Set(ids.flatMap(id => topology.edges.get(id)?.uses.map(use => use.faceId) ?? []))
    case 'face': return new Set(ids.filter(id => topology.faces.has(id)))
    case 'island': return new Set(ids.flatMap(id => topology.islands.get(id) ?? []))
  }
}

/** A selected-face projection must create an independent editable UV patch.
 * Mark valid manifold boundaries as cuts even where the coordinates coincide. */
export function uvProjectionBoundaryCuts(topology: UvTopology | undefined, selected: ReadonlySet<string>): string[] {
  if (!topology || selected.size === topology.faces.size) return []
  const cuts: string[] = []
  for (const edge of Array.from(topology.edges.values())) {
    const [a, b] = edge.uses
    if (edge.uses.length !== 2 || topology.cuts.has(edge.id) || selected.has(a.faceId) === selected.has(b.faceId)) continue
    if (a.from.vertexId === b.to.vertexId && a.to.vertexId === b.from.vertexId && a.from.vertexId !== a.to.vertexId) cuts.push(edge.id)
  }
  return cuts
}

/** Return only the editable UV handles belonging to the chosen boundary.
 * Reject nonmanifold, degenerate and inconsistent-winding cuts atomically.
 * Corner coordinates remain identical so the sampled texture stays in place. */
export function uvCutCorners(topology: UvTopology, ids: readonly string[]): Readonly<Record<string, UvPoint>> {
  const result: Record<string, UvPoint> = {}
  for (const id of ids) {
    const edge = topology.edges.get(id)
    if (!edge || edge.uses.length !== 2) throw new Error('Cut UV requires two faces on every selected edge.')
    const [a, b] = edge.uses
    if (a.from.vertexId !== b.to.vertexId || a.to.vertexId !== b.from.vertexId || a.from.vertexId === a.to.vertexId)
      throw new Error('Cut UV requires a non-degenerate, consistently wound edge.')
    if (topology.cuts.has(id)) continue
    for (const corner of [b.from, b.to]) result[corner.id] = corner.uv
  }
  return result
}
