import type { MeshEdge, MeshSnapshot } from './meshSnapshot'

export type EdgeSelectionAction = 'loop' | 'ring' | 'parallel'

export const edgeSelectionActions = [
  { id: 'loop', label: 'Edge Loop', description: 'Continue through opposite edges at regular vertices.' },
  { id: 'ring', label: 'Edge Ring', description: 'Select opposite edges across quads.' },
  { id: 'parallel', label: 'Select Parallel Edges', description: 'Match the last selected edge within five degrees.' },
] as const

/** Expand fixed logical edge IDs without using display triangulation. Rings
 * cross opposite sides of quads. Loops cross valence-four vertices by ignoring
 * the faces incident to the incoming edge and stop at poles. Parallel matches
 * unoriented local edge vectors and ignores degenerate positions. */
export function expandEdgeSelection(mesh: MeshSnapshot, ids: readonly string[], action: EdgeSelectionAction): readonly string[] {
  const edges = new Map(mesh.edges.map(edge => [edge.id, edge]))
  const visited = new Set(ids.filter(id => edges.has(id)))
  if (!visited.size) return []
  if (action === 'parallel') return parallelEdges(mesh, Array.from(visited).at(-1)!)
  const halves = new Map(mesh.halfEdges.map(half => [half.id, half]))
  const faces = new Map(mesh.faces.map(face => [face.id, face]))
  const incident = new Map<string, MeshEdge[]>()
  if (action === 'loop') {
    for (const edge of mesh.edges) for (const vertex of edge.vertices) {
      const entries = incident.get(vertex) ?? []
      entries.push(edge)
      incident.set(vertex, entries)
    }
  }
  const pending = Array.from(visited)
  while (pending.length) {
    const edge = edges.get(pending.pop()!)!
    const neighbours = action === 'ring' ? edge.halfEdgeIds.flatMap(id => {
      const half = halves.get(id), face = half && faces.get(half.faceId)
      if (face?.corners.length !== 4) return []
      const index = face.corners.findIndex(corner => corner.halfEdgeId === id)
      const opposite = halves.get(face.corners[(index + 2) % 4].halfEdgeId)
      return opposite ? [opposite.edgeId] : []
    }) : edge.vertices.flatMap(vertex => {
      const around = incident.get(vertex) ?? []
      if (around.length !== 4 || around.some(candidate => candidate.halfEdgeIds.length !== 2 ||
        candidate.halfEdgeIds.some(id => faces.get(halves.get(id)?.faceId ?? '')?.corners.length !== 4))) return []
      const attached = new Set(edge.halfEdgeIds.map(id => halves.get(id)?.faceId))
      const opposite = around.filter(candidate => candidate.id !== edge.id && candidate.halfEdgeIds.length === 2 &&
        candidate.halfEdgeIds.every(id => !attached.has(halves.get(id)?.faceId)))
      return opposite.length === 1 ? [opposite[0].id] : []
    })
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
