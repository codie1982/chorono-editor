import { meshBorderEdges, meshElements } from './meshSnapshot'
import type { MeshEdge, MeshSnapshot } from './meshSnapshot'
import { topologyFingerprint } from '../stack/contracts'

export type PolySelectionMode = 'object' | 'vertex' | 'edge' | 'border' | 'polygon' | 'element'
/** View-local edit context. The fingerprint closes the context if Undo or a
 * source replacement changes the producer's logical connectivity. */
export interface PolyEditSelection { readonly objectId: string; readonly sourceFingerprint: string; readonly xray?: boolean; readonly mode: PolySelectionMode; readonly ids: readonly string[] }
export interface PolyScreenPoint { readonly x: number; readonly y: number; readonly depth: number }
export interface PolyProjection { readonly vertices: Readonly<Record<string, PolyScreenPoint>>; readonly visibleFaces: readonly string[]; readonly visibleVertices?: readonly string[]; readonly visibleMidpoints?: Readonly<Record<string, PolyScreenPoint>> }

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

/** IDs selected by a click remain view-local. Border selects a connected open
 * edge loop; Element selects the full connected face island. */
export function expandPolySelection(mesh: MeshSnapshot, mode: PolySelectionMode, id: string): readonly string[] {
  if (mode === 'element') {
    return elementForFace(mesh, id)
  }
  if (mode !== 'border') {
    const valid = mode === 'object' || (mode === 'vertex' ? mesh.vertices : mode === 'edge' ? mesh.edges : mesh.faces).some(value => value.id === id)
    return valid ? [id] : []
  }
  const boundary = meshBorderEdges(mesh)
  const start = boundary.find(edge => edge.id === id)
  if (!start) return []
  const adjacent = new Map<string, MeshEdge[]>()
  for (const edge of boundary) for (const vertex of edge.vertices) {
    const edges = adjacent.get(vertex) ?? []
    edges.push(edge); adjacent.set(vertex, edges)
  }
  const visited = new Set([start.id]), pending = [start]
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
