import type { MeshHalfEdge, MeshSnapshot } from './meshSnapshot'

/** Oriented open-boundary loops of a validated two-manifold surface. Traversal
 * rotates through each vertex fan, keeping the surface on the same side.
 * Loops start at the smallest half-edge ID, independent of storage order.
 * No geometric welding, positions or source data change. Invalid connectivity
 * fails explicitly rather than returning a partial/open boundary chain. */
export function meshBoundaryLoops(mesh: MeshSnapshot): readonly (readonly MeshHalfEdge[])[] {
  const halves = new Map(mesh.halfEdges.map(half => [half.id, half]))
  const remaining = new Set(mesh.halfEdges.filter(half => !half.twinId).map(half => half.id))
  const loops: MeshHalfEdge[][] = []
  for (const start of Array.from(remaining).sort()) {
    if (!remaining.has(start)) continue
    const loop: MeshHalfEdge[] = []; let current = start, steps = 0
    do {
      const half = halves.get(current)
      if (!half || !remaining.delete(current)) throw new Error('NON_MANIFOLD: invalid boundary loop.')
      loop.push(half)
      let next = halves.get(half.nextId)!
      while (next.twinId) {
        if (++steps > mesh.halfEdges.length * 2) throw new Error('Boundary traversal budget exceeded.')
        next = halves.get(halves.get(next.twinId)!.nextId)!
      }
      current = next.id
    } while (current !== start)
    loops.push(loop)
  }
  return loops
}
