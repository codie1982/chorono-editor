import { meshBorderEdges, meshElements } from './meshSnapshot'
import type { MeshEdge, MeshSnapshot } from './meshSnapshot'
import { topologyFingerprint } from '../stack/contracts'

export type PolySelectionMode = 'object' | 'vertex' | 'edge' | 'border' | 'polygon' | 'element'
/** View-local edit context. The fingerprint closes the context if Undo or a
 * source replacement changes the producer's logical connectivity. */
export interface PolyEditSelection {
  readonly objectId: string
  readonly sourceFingerprint: string
  readonly xray?: boolean
  readonly ignoreBackfacing?: boolean
  readonly mode: PolySelectionMode
  readonly ids: readonly string[]
}
export interface PolyScreenPoint { readonly x: number; readonly y: number; readonly depth: number }
export interface PolyProjection { readonly vertices: Readonly<Record<string, PolyScreenPoint>>; readonly visibleFaces: readonly string[]; readonly visibleVertices?: readonly string[]; readonly visibleMidpoints?: Readonly<Record<string, PolyScreenPoint>> }

export const polySelectionStepActions = [
  { id: 'grow', label: 'Grow Selection' },
  { id: 'shrink', label: 'Shrink Selection' },
] as const
export type PolySelectionStepAction = (typeof polySelectionStepActions)[number]['id']
type PolySelectionStepMode = 'vertex' | 'edge' | 'polygon'

/** One-ring edits act on individual components. Border and Element represent whole connected groups. */
export function supportsPolySelectionStep(mode: PolySelectionMode): mode is PolySelectionStepMode {
  return mode === 'vertex' || mode === 'edge' || mode === 'polygon'
}

/** Add one topological ring or remove selected IDs touching an unselected
 * neighbour. Edges neighbour at vertices, polygons across edges, and vertices
 * along edges. An open boundary contributes only its actual neighbours.
 * Retained IDs keep their selection order and new IDs follow mesh order.
 * Unknown IDs are ignored. Uses linear incidence scans without writing the mesh. */
export function stepPolySelection(mesh: MeshSnapshot, mode: PolySelectionStepMode, ids: readonly string[],
  action: PolySelectionStepAction): readonly string[] {
  if (!ids.length) return ids
  const domain = polyComponentIds(mesh, mode)
  const valid = new Set(domain)
  const selected = new Set(ids.filter(id => valid.has(id)))
  const grow = action === 'grow'
  const touches = new Set<string>()
  const isSeed = (id: string) => selected.has(id) === grow

  if (mode === 'vertex') {
    for (const { vertices: [a, b] } of mesh.edges) {
      if (isSeed(a)) touches.add(b)
      if (isSeed(b)) touches.add(a)
    }
  } else if (mode === 'edge') {
    const seedVertices = new Set<string>()
    for (const edge of mesh.edges) if (isSeed(edge.id)) edge.vertices.forEach(id => seedVertices.add(id))
    for (const edge of mesh.edges) if (edge.vertices.some(id => seedVertices.has(id))) touches.add(edge.id)
  } else {
    const seedEdges = new Set<string>()
    for (const half of mesh.halfEdges) if (isSeed(half.faceId)) seedEdges.add(half.edgeId)
    for (const half of mesh.halfEdges) if (seedEdges.has(half.edgeId)) touches.add(half.faceId)
  }

  return grow
    ? updatePolySelection(Array.from(selected), domain.filter(id => touches.has(id)), 'add')
    : updatePolySelection(Array.from(selected), Array.from(touches), 'subtract')
}

/** Resolve view-local component IDs to explicit logical vertices for M47.
 * Edge/border endpoints and face/element corners are deduplicated in mesh order.
 * A stale fingerprint fails instead of capturing another stage's indices. */
export function polySelectionVertexIds(mesh: MeshSnapshot, selection: PolyEditSelection): readonly string[] {
  if (selection.sourceFingerprint !== topologyFingerprint(mesh)) throw new Error('Needs Rebind: component selection topology changed.')
  const selected = new Set(selection.ids)
  if (selection.mode === 'object') return mesh.vertices.map(vertex => vertex.id)
  if (selection.mode === 'vertex') return mesh.vertices.filter(vertex => selected.has(vertex.id)).map(vertex => vertex.id)
  const vertices = new Set(selection.mode === 'edge' || selection.mode === 'border'
    ? mesh.edges.filter(edge => selected.has(edge.id)).flatMap(edge => edge.vertices)
    : mesh.faces.filter(face => selected.has(face.id)).flatMap(face => face.corners.map(corner => corner.vertexId)))
  return mesh.vertices.filter(vertex => vertices.has(vertex.id)).map(vertex => vertex.id)
}

/** Convert selected face boundaries to their logical edges and edge endpoints
 * to vertices. Keep the applicable selection when changing component type in
 * the viewport, Inspector, keyboard shortcuts or menus. */
export function convertPolySelection(mesh: MeshSnapshot, selection: PolyEditSelection, mode: PolySelectionMode): readonly string[] {
  if (!selection.ids.length || selection.sourceFingerprint !== topologyFingerprint(mesh)) return []
  if (mode === 'vertex' && selection.mode !== 'object') return polySelectionVertexIds(mesh, selection)
  if (mode === 'edge' && (selection.mode === 'polygon' || selection.mode === 'element')) {
    const faces = new Set(selection.ids), edges = new Set(mesh.halfEdges.filter(half => faces.has(half.faceId)).map(half => half.edgeId))
    return mesh.edges.filter(edge => edges.has(edge.id)).map(edge => edge.id)
  }
  if (mode === 'edge' && selection.mode === 'border') return expandPolySelectionIds(mesh, mode, selection.ids)
  return []
}

/** IDs selected by a click remain view-local. Border selects a connected open
 * edge loop; Element selects the full connected face island. */
export function expandPolySelection(mesh: MeshSnapshot, mode: PolySelectionMode, id: string): readonly string[] {
  return expandPolySelectionIds(mesh, mode, [id])
}

/** Resolve the entire region's hit set. Shared border loops and elements are
 * traversed once, even when many hits belong to the same connected component. */
export function expandPolySelectionIds(mesh: MeshSnapshot, mode: PolySelectionMode, ids: readonly string[]): readonly string[] {
  if (!ids.length || mode === 'object') return ids
  const seeds = new Set(ids)
  if (mode === 'element') {
    return meshElements(mesh).filter(element => element.some(face => seeds.has(face))).flat()
  }
  if (mode !== 'border') {
    const valid = new Set(polyComponentIds(mesh, mode))
    return ids.filter(id => valid.has(id))
  }
  const boundary = meshBorderEdges(mesh)
  const pending = boundary.filter(edge => seeds.has(edge.id))
  if (!pending.length) return []
  const adjacent = new Map<string, MeshEdge[]>()
  for (const edge of boundary) for (const vertex of edge.vertices) {
    const edges = adjacent.get(vertex) ?? []
    edges.push(edge); adjacent.set(vertex, edges)
  }
  const visited = new Set(pending.map(edge => edge.id))
  while (pending.length) {
    const edge = pending.pop()!
    for (const next of edge.vertices.flatMap(vertex => adjacent.get(vertex) ?? [])) if (!visited.has(next.id)) {
      visited.add(next.id); pending.push(next)
    }
  }
  return Array.from(visited)
}

/** List IDs in mesh order for Select All. Face IDs represent entire elements
 * collectively; border IDs include only edges with a single incident face. */
export function polyComponentIds(mesh: MeshSnapshot, mode: Exclude<PolySelectionMode, 'object'>): readonly string[] {
  if (mode === 'vertex') return mesh.vertices.map(vertex => vertex.id)
  if (mode === 'border') return meshBorderEdges(mesh).map(edge => edge.id)
  if (mode === 'edge') return mesh.edges.map(edge => edge.id)
  return mesh.faces.map(face => face.id)
}

/** Connected faces joined by authored mesh edges. */
export function elementForFace(mesh: MeshSnapshot, faceId: string): readonly string[] {
  return meshElements(mesh).find(element => element.includes(faceId)) ?? []
}

/** Compose replace/add/subtract selection without changing scene source. */
export function updatePolySelection(current: readonly string[], clicked: readonly string[], mode: 'replace' | 'add' | 'subtract'): readonly string[] {
  if (mode === 'replace') return Array.from(new Set(clicked))
  const values = new Set(current)
  for (const id of clicked) mode === 'add' ? values.add(id) : values.delete(id)
  return Array.from(values)
}
