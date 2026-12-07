import type { MeshCorner, MeshEdge, MeshFace, MeshSnapshot } from './meshSnapshot'

export const MAX_CONNECT_EDGES = 8192

interface FaceCut {
  readonly face: MeshFace
  readonly corners: readonly [MeshCorner, MeshCorner]
}

/** Resolve compatible opposite-edge pairs on the input topology. Each new
 * connection belongs to one quad and every selected edge must contribute.
 * Faces with a third selected edge or two intersecting pairs are ambiguous.
 * Non-target neighbours only receive the shared edge splits. The old two-edge
 * operation still uses the first matching face and preserves input order. */
export function edgeConnectTargets(mesh: MeshSnapshot, ids: readonly string[]): {
  readonly edges: readonly MeshEdge[]
  readonly edgeByHalf: ReadonlyMap<string, string>
  readonly cuts: readonly FaceCut[]
} | undefined {
  const selected = new Set(ids)
  if (ids.length < 2 || ids.length > MAX_CONNECT_EDGES || selected.size !== ids.length) return
  const matching = mesh.edges.filter(edge => selected.has(edge.id))
  if (matching.length !== ids.length) return
  const edges = ids.length === 2 && matching[0].id !== ids[0] ? [...matching].reverse() : matching
  const edgeByHalf = new Map(edges.flatMap(edge => edge.halfEdgeIds.map(half => [half, edge.id] as const)))
  const covered = new Set<string>()
  const cuts: FaceCut[] = []
  for (const face of mesh.faces) {
    if (face.corners.length !== 4) continue
    const selectedCorners = face.corners.map(corner => edgeByHalf.has(corner.halfEdgeId))
    const start = selectedCorners[0] && selectedCorners[2] ? 0 : selectedCorners[1] && selectedCorners[3] ? 1 : -1
    if (start < 0) continue
    if (selectedCorners[(start + 1) % 4] || selectedCorners[(start + 3) % 4]) return
    const a = face.corners[start], b = face.corners[start + 2]
    cuts.push({ face, corners: [a, b] })
    covered.add(edgeByHalf.get(a.halfEdgeId)!)
    covered.add(edgeByHalf.get(b.halfEdgeId)!)
    if (ids.length === 2) break
  }
  if (covered.size === edges.length) return { edges, edgeByHalf, cuts }
}
