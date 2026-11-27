import type { UvCorner, UvEdgeUse, UvFace, UvTopology } from '../uvTopology'

export type UvTriangle = readonly [number, number, number]

export interface UvDiskChart {
  readonly id: string
  readonly vertices: readonly (readonly UvCorner[])[]
  readonly triangles: readonly { indices: UvTriangle; faceId: string }[]
  readonly boundary: readonly number[]
}

interface Join {
  id: string
  uses: readonly [UvEdgeUse, UvEdgeUse]
}

interface ChartGroup {
  faces: readonly UvFace[]
  joins: readonly Join[]
  tree: ReadonlySet<string>
}

/** Extract orientable selected disk charts independent of existing UV samples.
 * Explicit seams/cuts and the selection boundary split corner ownership. For
 * a closed or multiply bounded chart, optionally cut the non-tree dual edges.
 * Returned cuts are candidates until the caller applies the coordinate result. */
export function extractUvDiskCharts(topology: UvTopology, selectedIds: readonly string[], autoCut: boolean) {
  const selected = new Set(selectedIds)
  const faces = Array.from(topology.faces.values()).filter(face => selected.has(face.id))
  if (!faces.length || faces.length !== selected.size) throw new Error('Select valid faces to unwrap.')
  validateVertexFans(topology, faces)
  const neighbors = new Map(faces.map(face => [face.id, [] as Join[]]))
  const cuts: string[] = []
  for (const edge of Array.from(topology.edges.values())) {
    const uses = edge.uses.filter(use => selected.has(use.faceId))
    if (!uses.length) continue
    const [a, b] = uses
    if (edge.uses.length > 2) throw new Error(`Edge ${edge.id} is nonmanifold.`)
    if (a.from.vertexId === a.to.vertexId) throw new Error(`Edge ${edge.id} is degenerate.`)
    if (!b) continue
    if (a.from.vertexId !== b.to.vertexId || a.to.vertexId !== b.from.vertexId)
      throw new Error(`Edge ${edge.id} has inconsistent face winding.`)
    if (topology.cuts.has(edge.id) || topology.seams.has(edge.id)) {
      if (!topology.cuts.has(edge.id)) cuts.push(edge.id)
      continue
    }
    const join: Join = { id: edge.id, uses: [a, b] }
    neighbors.get(a.faceId)!.push(join)
    neighbors.get(b.faceId)!.push(join)
  }

  const charts: UvDiskChart[] = []
  for (const group of chartGroups(faces, neighbors)) {
    let chart = assembleDisk(group.faces, group.joins)
    if (!chart && autoCut) {
      const retained = group.joins.filter(join => group.tree.has(join.id))
      chart = assembleDisk(group.faces, retained)
      if (chart) cuts.push(...group.joins.filter(join => !group.tree.has(join.id)).map(join => join.id))
    }
    if (!chart) throw new Error(`Chart at ${group.faces[0].id} requires a disk boundary. Add seams or enable automatic cuts.`)
    charts.push(chart)
  }
  return { charts, cuts: cuts.sort() }
}

/** Distinguish a source bow tie from a deliberate UV cut or a disjoint
 * selection. Check the full geometric fan at vertices touched by the solve. */
function validateVertexFans(topology: UvTopology, faces: readonly UvFace[]): void {
  const wanted = new Set(faces.flatMap(face => face.corners.map(corner => corner.vertexId)))
  const groups = new Map<string, string[]>()
  const adjacent = new Map<string, string[]>()
  for (const face of Array.from(topology.faces.values())) for (const corner of face.corners) {
    if (!wanted.has(corner.vertexId)) continue
    const group = groups.get(corner.vertexId) ?? []
    if (!groups.has(corner.vertexId)) groups.set(corner.vertexId, group)
    group.push(corner.id)
    adjacent.set(corner.id, [])
  }
  for (const edge of Array.from(topology.edges.values())) {
    if (!edge.uses.some(use => wanted.has(use.from.vertexId) || wanted.has(use.to.vertexId))) continue
    if (edge.uses.length > 2) throw new Error(`Edge ${edge.id} is nonmanifold.`)
    const [a, b] = edge.uses
    if (!b) continue
    if (a.from.vertexId !== b.to.vertexId || a.to.vertexId !== b.from.vertexId)
      throw new Error(`Edge ${edge.id} has inconsistent face winding.`)
    adjacent.get(a.from.id)?.push(b.to.id)
    adjacent.get(b.to.id)?.push(a.from.id)
    adjacent.get(a.to.id)?.push(b.from.id)
    adjacent.get(b.from.id)?.push(a.to.id)
  }
  for (const [vertex, corners] of Array.from(groups)) {
    const seen = new Set([corners[0]]), queue = [corners[0]]
    for (let i = 0; i < queue.length; i++) {
      for (const next of adjacent.get(queue[i]) ?? []) {
        if (seen.has(next)) continue
        seen.add(next)
        queue.push(next)
      }
    }
    if (seen.size !== corners.length) throw new Error(`Vertex ${vertex} has a disconnected geometric fan (bow tie).`)
  }
}

/** Group selected faces by traversable edges, retaining a deterministic dual
 * spanning tree for use only if the original component is not a disk. */
function chartGroups(faces: readonly UvFace[], neighbors: ReadonlyMap<string, readonly Join[]>): ChartGroup[] {
  const byId = new Map(faces.map(face => [face.id, face]))
  const used = new Set<string>(), groups: ChartGroup[] = []
  for (const seed of faces) {
    if (used.has(seed.id)) continue
    const group = [seed], tree = new Set<string>(), joins = new Set<Join>()
    used.add(seed.id)
    for (let i = 0; i < group.length; i++) {
      const face = group[i]
      for (const join of neighbors.get(face.id) ?? []) {
        joins.add(join)
        const next = join.uses[0].faceId === face.id ? join.uses[1].faceId : join.uses[0].faceId
        if (used.has(next)) continue
        used.add(next)
        tree.add(join.id)
        group.push(byId.get(next)!)
      }
    }
    groups.push({ faces: group, joins: Array.from(joins), tree })
  }
  return groups
}

/** Merge only matching corners across retained half-edge pairs. Boundary
 * links keep their actual face uses even when a seam ends at a shared vertex.
 * A valid disk has Euler characteristic one and one directed simple boundary. */
function assembleDisk(faces: readonly UvFace[], joins: readonly Join[]): UvDiskChart | undefined {
  const corners = faces.flatMap(face => face.corners)
  const ids = new Map(corners.map((corner, i) => [corner.id, i]))
  const roots = Int32Array.from(corners, (_, i) => i)
  const find = (index: number) => {
    while (roots[index] !== index) {
      roots[index] = roots[roots[index]]
      index = roots[index]
    }
    return index
  }
  const interiorUses = new Set<string>()
  for (const { uses: [a, b] } of joins) {
    roots[find(ids.get(a.from.id)!)] = find(ids.get(b.to.id)!)
    roots[find(ids.get(a.to.id)!)] = find(ids.get(b.from.id)!)
    interiorUses.add(a.from.id)
    interiorUses.add(b.from.id)
  }
  const vertices: UvCorner[][] = [], byRoot = new Map<number, number>(), cornerVertex = new Map<string, number>()
  corners.forEach((corner, index) => {
    const root = find(index)
    let vertex = byRoot.get(root)
    if (vertex === undefined) {
      vertex = vertices.length
      byRoot.set(root, vertex)
      vertices.push([])
    }
    vertices[vertex].push(corner)
    cornerVertex.set(corner.id, vertex)
  })
  if (vertices.length - (corners.length - joins.length) + faces.length !== 1) return

  const next = new Map<number, number>(), incoming = new Set<number>()
  const triangles: UvDiskChart['triangles'][number][] = []
  for (const face of faces) {
    const indices = face.corners.map(corner => cornerVertex.get(corner.id)!)
    if (indices.length < 3 || new Set(indices).size !== indices.length) return
    // The native convex polygons and decoded GLB triangles share this draw order.
    for (let i = 1; i + 1 < indices.length; i++) triangles.push({ faceId: face.id, indices: [indices[0], indices[i], indices[i + 1]] })
    for (let i = 0; i < indices.length; i++) {
      if (interiorUses.has(face.corners[i].id)) continue
      const from = indices[i], to = indices[(i + 1) % indices.length]
      if (next.has(from) || incoming.has(to)) return
      next.set(from, to)
      incoming.add(to)
    }
  }
  if (next.size < 3) return
  const first = next.keys().next().value!
  const boundary = [first]
  let current = next.get(first)
  while (current !== first && current !== undefined && boundary.length < next.size) {
    boundary.push(current)
    current = next.get(current)
  }
  if (current !== first || boundary.length !== next.size) return
  return { id: faces[0].id, vertices, triangles, boundary }
}
