import type { MeshHalfEdge, MeshSnapshot } from './meshSnapshot'
import { meshBoundaryLoops } from './meshBoundaryLoops'

/** Return complete, oriented boundary loops containing only valid open-edge
 * IDs. Component tools require complete loops by default. Edge-chain
 * resolution also accepts a subset of the one loop containing its edges. */
export function selectedBoundaryLoops(mesh: MeshSnapshot, ids: readonly string[], whole = true): readonly (readonly MeshHalfEdge[])[] | undefined {
  const wanted = new Set(ids)
  if (!wanted.size) return
  const selected = meshBoundaryLoops(mesh).filter(loop => loop.some(half => wanted.has(half.edgeId)))
  if (selected.reduce((n, loop) => n + loop.filter(half => wanted.has(half.edgeId)).length, 0) !== wanted.size) return
  if (!whole || selected.every(loop => loop.every(half => wanted.has(half.edgeId)))) return selected
}

/** Resolve open edge selections into one oriented chain (including closed
 * chains). All selected edges must lie consecutively on the same boundary. */
export function selectedOpenChain(mesh: MeshSnapshot, ids: readonly string[]): readonly MeshHalfEdge[] | undefined {
  const loops = selectedBoundaryLoops(mesh, ids, false)
  if (loops?.length !== 1) return
  const loop = loops[0], selected = new Set(ids)
  if (selected.size === loop.length) return loop
  const start = loop.findIndex((half, i) => selected.has(half.edgeId)
    && !selected.has(loop[(i + loop.length - 1) % loop.length].edgeId))
  const ordered = [...loop.slice(start), ...loop.slice(0, start)]
  const chain = ordered.slice(0, selected.size)
  if (chain.every(half => selected.has(half.edgeId))) return chain
}

/** Preflight only the logical domain of Edge, Border and Face Bridge. A
 * face pair must expose two disjoint closed openings when the faces are removed. */
export function bridgeSelectionMatches(mesh: MeshSnapshot, mode: 'edge' | 'border' | 'polygon', ids: readonly string[]): boolean {
  if (mode === 'border') {
    const loops = selectedBoundaryLoops(mesh, ids)
    return loops?.length === 2 && loops[0].length === loops[1].length
  }
  if (ids.length !== 2 || ids[0] === ids[1]) return false
  if (mode === 'edge') {
    const edges = ids.map(id => mesh.edges.find(edge => edge.id === id))
    const [a, b] = edges
    return !!a && !!b && a.halfEdgeIds.length === 1 && b.halfEdgeIds.length === 1
      && !a.vertices.some(vertex => b.vertices.includes(vertex))
  }
  const a = mesh.faces.find(face => face.id === ids[0]), b = mesh.faces.find(face => face.id === ids[1])
  if (!a || !b || a.corners.length !== b.corners.length || a.corners.some(x => b.corners.some(y => x.vertexId === y.vertexId))) return false
  const halves = new Set(mesh.halfEdges.filter(half => half.twinId).map(half => half.id))
  return [a, b].every(face => face.corners.every(corner => halves.has(corner.halfEdgeId)))
}
