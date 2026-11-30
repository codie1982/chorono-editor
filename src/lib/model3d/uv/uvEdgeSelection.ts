import type { UvCorner, UvEdge, UvTopology } from './uvTopology'

/** Index traversable edges by vertex. Barriers include explicit seams and
 * cuts, degenerate/nonmanifold edges, and inconsistent winding. */
function uvEdgeGraph(topology: UvTopology) {
  const adjacent = new Map<string, UvEdge[]>()
  for (const edge of Array.from(topology.edges.values())) {
    const [a, b] = edge.uses
    if (edge.uses.length > 2 || a.from.vertexId === a.to.vertexId || topology.seams.has(edge.id) || topology.cuts.has(edge.id)
      || b && (a.from.vertexId !== b.to.vertexId || a.to.vertexId !== b.from.vertexId)) continue
    for (const vertex of [a.from.vertexId, a.to.vertexId]) {
      const edges = adjacent.get(vertex) ?? []
      if (!adjacent.has(vertex)) adjacent.set(vertex, edges)
      edges.push(edge)
    }
  }
  return adjacent
}

/** Signed edge vector leaving the specified endpoint, in mesh-local units. */
function outgoing(edge: UvEdge, vertex: string) {
  const { from, to } = edge.uses[0]
  const [start, end] = from.vertexId === vertex ? [from, to] : [to, from]
  const x = end.position[0] - start.position[0], y = end.position[1] - start.position[1], z = end.position[2] - start.position[2]
  return { end, x, y, z, length: Math.hypot(x, y, z) }
}

/** Follow the two most nearly straight edge continuations from a seed,
 * stopping at poles, barriers and ambiguous junctions. Never leave the mesh. */
export function uvEdgeLoop(topology: UvTopology, seed: string): readonly string[] {
  const start = topology.edges.get(seed)
  if (!start) return []
  const graph = uvEdgeGraph(topology)
  const selected = new Set([seed])
  for (const corner of [start.uses[0].from, start.uses[0].to]) {
    let vertex = corner.vertexId, edge = start
    for (;;) {
      const incoming = outgoing(edge, vertex)
      const candidates = (graph.get(vertex) ?? []).filter(item => item !== edge).map(item => {
        const next = outgoing(item, vertex)
        return { edge: item, end: next.end, dot: (incoming.x * next.x + incoming.y * next.y + incoming.z * next.z) / (incoming.length * next.length) }
      }).filter(candidate => candidate.dot < -.5).sort((a, b) => a.dot - b.dot)
      const [next, alternate] = candidates
      if (!next || alternate && alternate.dot - next.dot < 1e-6 || selected.has(next.edge.id)) break
      selected.add(next.edge.id)
      vertex = next.end.vertexId
      edge = next.edge
    }
  }
  return Array.from(selected)
}

/** Shortest connected edge chain between either endpoint of the two seed
 * edges. Costs are local Euclidean lengths. Equal costs keep mesh order. */
export function uvShortestEdgePath(topology: UvTopology, from: string, to: string): readonly string[] {
  const origin = topology.edges.get(from)?.uses[0], target = topology.edges.get(to)?.uses[0]
  if (!origin || !target) return []
  const graph = uvEdgeGraph(topology)
  const queue: { vertex: UvCorner; distance: number }[] = [origin.from, origin.to].map(vertex => ({ vertex, distance: 0 }))
  const best = new Map(queue.map(item => [item.vertex.vertexId, 0]))
  const parents = new Map<string, { id: string; previous: string }>()
  while (queue.length) {
    queue.sort((a, b) => b.distance - a.distance)
    const { vertex, distance } = queue.pop()!, id = vertex.vertexId
    if (distance !== best.get(id)) continue
    if (id === target.from.vertexId || id === target.to.vertexId) {
      const path = [to]
      let link = parents.get(id)
      while (link) { path.push(link.id); link = parents.get(link.previous) }
      return Array.from(new Set([from, ...path.reverse()]))
    }
    for (const edge of graph.get(id) ?? []) {
      const next = outgoing(edge, id), cost = distance + next.length, end = next.end.vertexId
      if (!(next.length > 0) || cost >= (best.get(end) ?? Infinity)) continue
      best.set(end, cost)
      parents.set(end, { id: edge.id, previous: id })
      queue.push({ vertex: next.end, distance: cost })
    }
  }
  return []
}
