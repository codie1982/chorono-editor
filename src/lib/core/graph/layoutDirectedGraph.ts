import { dependencyOrder } from './dependencyOrder'

interface LayoutNode {
  id: string
  width: number
  height: number
  x?: number
  y?: number
}
interface LayoutEdge {
  from: string
  to: string
  fromOrder?: number
  toOrder?: number
}
interface LayoutPoint { x: number; y: number }

const columnGap = 100, rowGap = 48, inset = 32

/** Collect DFS back edges for ranking only. Feedback links remain in the graph
 * and take part in ordering, so cyclic state machines still receive a layout. */
function rankableEdges(nodes: readonly string[], outgoing: ReadonlyMap<string, LayoutEdge[]>): LayoutEdge[] {
  const visited = new Set<string>(), active = new Set<string>(), result: LayoutEdge[] = []
  for (const root of nodes) {
    if (visited.has(root)) continue
    const stack = [{ id: root, index: 0 }]
    visited.add(root); active.add(root)
    while (stack.length) {
      const frame = stack[stack.length - 1]
      const edge = outgoing.get(frame.id)?.[frame.index++]
      if (!edge) { active.delete(frame.id); stack.pop(); continue }
      if (active.has(edge.to)) continue
      result.push(edge)
      if (visited.has(edge.to)) continue
      visited.add(edge.to); active.add(edge.to); stack.push({ id: edge.to, index: 0 })
    }
  }
  return result
}

/** Lay out graph cards in left-to-right flow using editor-local CSS units.
 * Card sizes are positive and IDs unique. Uses reverse dependency ranks and
 * deterministic median sweeps over adjacent connections and their port order.
 * Cycles and long links can still have crossings. Isolated cards form a
 * separate right-hand column. An optional terminal card keeps its supplied
 * position, with isolated cards below it. Returns positions without mutating
 * inputs or changing links. */
export function layoutDirectedGraph(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[],
  { anchorId }: { anchorId?: string } = {}): Record<string, LayoutPoint> {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const incoming = new Map<string, LayoutEdge[]>(), outgoing = new Map<string, LayoutEdge[]>()
  for (const edge of edges) {
    if (edge.from === edge.to || !byId.has(edge.from) || !byId.has(edge.to)) continue
    const outputs = outgoing.get(edge.from) ?? []
    outputs.push(edge); outgoing.set(edge.from, outputs)
    const inputs = incoming.get(edge.to) ?? []
    inputs.push(edge); incoming.set(edge.to, inputs)
  }
  const connected = nodes.filter(node => incoming.has(node.id) || outgoing.has(node.id)).map(node => node.id)
  const forward = rankableEdges(connected, outgoing)
  const { order } = dependencyOrder(connected, forward.map(edge => [edge.from, edge.to]))
  const rank = new Map<string, number>()
  const successor = new Map<string, string[]>()
  for (const { from, to } of forward) {
    const targets = successor.get(from) ?? []
    targets.push(to); successor.set(from, targets)
  }
  let last = 0
  for (const id of order.reverse()) {
    const level = (successor.get(id) ?? []).reduce((value, to) => Math.max(value, rank.get(to)! + 1), 0)
    rank.set(id, level); last = Math.max(last, level)
  }
  const anchor = anchorId === undefined ? undefined : byId.get(anchorId)
  if (anchor) rank.set(anchor.id, 0)
  const columns: string[][] = Array.from({ length: last + 1 }, () => [])
  for (const { id } of nodes) if (rank.has(id)) columns[last - rank.get(id)!].push(id)

  const indexes = new Map<string, number>()
  const refreshIndexes = (column: string[]) => column.forEach((id, index) => indexes.set(id, index))
  columns.forEach(refreshIndexes)
  /** Neighbor positions guide ordering. Fractional offsets preserve port order
   * even when several nodes share a single neighbor. */
  const columnSweep = (index: number, pullFromLeft: boolean) => {
    const column = columns[index], scores = new Map<string, number>()
    for (const id of column) {
      const adjacent = pullFromLeft ? incoming.get(id) : outgoing.get(id)
      const samples: number[] = []
      for (const edge of adjacent ?? []) {
        const other = pullFromLeft ? edge.from : edge.to
        if (last - rank.get(other)! === index + (pullFromLeft ? -1 : 1)) {
          const port = pullFromLeft ? edge.fromOrder : edge.toOrder
          samples.push(indexes.get(other)! + Math.atan(port ?? 0) / Math.PI)
        }
      }
      samples.sort((a, b) => a - b)
      const middle = Math.floor(samples.length / 2)
      scores.set(id, samples.length ? (samples[middle] + samples[Math.floor((samples.length - 1) / 2)]) / 2 : indexes.get(id)!)
    }
    column.sort((a, b) => a === b ? 0 : a === anchor?.id ? -1 : b === anchor?.id ? 1 : scores.get(a)! - scores.get(b)!)
    refreshIndexes(column)
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let index = 1; index <= last; index++) columnSweep(index, true)
    for (let index = last - 1; index >= 0; index--) columnSweep(index, false)
  }
  const result = new Map<string, LayoutPoint>()
  const widths = columns.map(ids => ids.reduce((width, id) => Math.max(width, byId.get(id)!.width), 0))
  const anchorX = anchor?.x ?? inset, anchorY = anchor?.y ?? inset
  let x = anchor ? anchorX - widths.slice(0, -1).reduce((width, next) => width + next + columnGap, 0) : inset
  columns.forEach((ids, index) => {
    let y = anchorY
    for (const id of ids) {
      result.set(id, { x, y })
      y += byId.get(id)!.height + rowGap
    }
    if (widths[index]) x += widths[index] + columnGap
  })
  let y = anchor ? columns[last].reduce((bottom, id) => bottom + byId.get(id)!.height + rowGap, anchorY) : inset
  for (const node of nodes) if (!rank.has(node.id)) {
    result.set(node.id, { x: anchor ? anchorX : x, y })
    y += node.height + rowGap
  }
  return Object.fromEntries(result)
}
