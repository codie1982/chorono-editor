import type { MeshEdge, MeshSnapshot } from './meshSnapshot'
import { meshStripRoutes } from '@/lib/selection/meshSelectionPath'

export type EdgeSelectionAction = 'loop' | 'ring' | 'parallel'

export const edgeSelectionActions = [
  { id: 'loop', label: 'Edge Loop', description: 'Continue through opposite edges at regular vertices.' },
  { id: 'ring', label: 'Edge Ring', description: 'Select opposite edges across quads.' },
  { id: 'parallel', label: 'Select Parallel Edges', description: 'Match the last selected edge within five degrees.' },
] as const

type EdgePathKind = 'ring' | 'loop'
export type PolyEdgePath = { kind: EdgePathKind; ids: readonly string[] }

/** Index a logical cage once for Ring/Loop commands or hover queries. Renders
 * never enter the traversal, so triangulation diagonals cannot affect it. */
export class PolyEdgeRoutes {
  private readonly edges
  private readonly halves
  private readonly faces
  private readonly incident = new Map<string, MeshEdge[]>()

  constructor(mesh: MeshSnapshot, indexLoop = true) {
    this.edges = new Map(mesh.edges.map(edge => [edge.id, edge]))
    this.halves = new Map(mesh.halfEdges.map(half => [half.id, half]))
    this.faces = new Map(mesh.faces.map(face => [face.id, face]))
    if (indexLoop) for (const edge of mesh.edges) for (const vertex of edge.vertices) {
      const entries = this.incident.get(vertex) ?? []
      entries.push(edge)
      this.incident.set(vertex, entries)
    }
  }

  /** Return the unique shortest Ring or Loop path between two different
   * edges. Equal-length paths are ambiguous and make no preview. */
  path(from: string, to: string): PolyEdgePath | undefined {
    if (from === to || !this.edges.has(from) || !this.edges.has(to)) return undefined
    const paths = (['ring', 'loop'] as const).flatMap(kind => meshStripRoutes(from, to, id => this.neighbours(id, kind))
      .map(ids => ({ kind, ids })))
    paths.sort((a, b) => a.ids.length - b.ids.length)
    return paths[0]?.ids.length !== paths[1]?.ids.length ? paths[0] : undefined
  }

  /** Each participating side has a unique opposite. Rings cross quads. A
   * loop advances only at interior valence-four quad vertices. */
  neighbours(id: string, kind: EdgePathKind): readonly string[] {
    const edge = this.edges.get(id)
    if (!edge || edge.halfEdgeIds.length > 2) return []
    const { halves, faces } = this
    return kind === 'ring' ? edge.halfEdgeIds.flatMap(halfId => {
      const half = halves.get(halfId), face = half && faces.get(half.faceId)
      if (face?.corners.length !== 4) return []
      const index = face.corners.findIndex(corner => corner.halfEdgeId === halfId)
      const opposite = halves.get(face.corners[(index + 2) % 4].halfEdgeId)
      const oppositeEdge = opposite && this.edges.get(opposite.edgeId)
      return oppositeEdge && oppositeEdge.halfEdgeIds.length <= 2 ? [oppositeEdge.id] : []
    }) : edge.vertices.flatMap(vertex => {
      const around = this.incident.get(vertex) ?? []
      if (around.length !== 4 || around.some(candidate => candidate.halfEdgeIds.length !== 2 ||
        candidate.halfEdgeIds.some(halfId => faces.get(halves.get(halfId)?.faceId ?? '')?.corners.length !== 4))) return []
      const attached = new Set(edge.halfEdgeIds.map(halfId => halves.get(halfId)?.faceId))
      const opposite = around.filter(candidate => candidate.id !== id && candidate.halfEdgeIds.every(halfId => !attached.has(halves.get(halfId)?.faceId)))
      return opposite.length === 1 ? [opposite[0].id] : []
    })
  }
}

/** Expand fixed logical edge IDs without using display triangulation. Rings
 * cross opposite sides of quads. Loops cross valence-four vertices by ignoring
 * the faces incident to the incoming edge and stop at poles. Parallel matches
 * unoriented local edge vectors and ignores degenerate positions. */
export function expandEdgeSelection(mesh: MeshSnapshot, ids: readonly string[], action: EdgeSelectionAction): readonly string[] {
  const edges = new Set(mesh.edges.map(edge => edge.id))
  const visited = new Set(ids.filter(id => edges.has(id)))
  if (!visited.size) return []
  if (action === 'parallel') return parallelEdges(mesh, Array.from(visited).at(-1)!)
  const topology = new PolyEdgeRoutes(mesh, action === 'loop')
  const pending = Array.from(visited)
  while (pending.length) {
    const neighbours = topology.neighbours(pending.pop()!, action)
    for (const id of neighbours) if (!visited.has(id)) { visited.add(id); pending.push(id) }
  }
  return mesh.edges.filter(edge => visited.has(edge.id)).map(edge => edge.id)
}

/** Compare normalized dot products against a five-degree angle tolerance. */
function parallelEdges(mesh: MeshSnapshot, seed: string): readonly string[] {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const directions = mesh.edges.map(edge => {
    const [a, b] = edge.vertices.map(id => positions.get(id)!)
    const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z, length = Math.hypot(x, y, z)
    return { id: edge.id, unit: length > 1e-8 ? { x: x / length, y: y / length, z: z / length } : undefined }
  })
  const reference = directions.find(edge => edge.id === seed)?.unit
  const tolerance = Math.cos(5 * Math.PI / 180)
  return directions.filter(({ id, unit }) => id === seed || unit && reference &&
    Math.abs(reference.x * unit.x + reference.y * unit.y + reference.z * unit.z) >= tolerance).map(edge => edge.id)
}
