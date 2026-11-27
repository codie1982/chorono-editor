import type { UvPoint } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import type { UvTransformPoint, UvTransformScope, UvTransformSelection } from './uvTransformSelection'
import type { UvAxis } from './uvAffine'

export interface UvAlignOptions {
  readonly direction: 'line' | UvAxis
  readonly keepEnds: boolean
  readonly spacing: 'relative' | 'equal'
}

/** Straighten an open, unbranched UV chain in its source edge order. The
 * free line is fixed by its endpoints. Axis modes keep the selected parallel
 * extent and center the line across its perpendicular span. Distances use
 * square texels, including the relative spacing of the original chain. */
export function alignUvChain(topology: UvTopology, scope: UvTransformScope, selection: UvTransformSelection,
  { direction, keepEnds, spacing }: UvAlignOptions, [w, h]: UvPoint): ReadonlyMap<UvTransformPoint, UvPoint> {
  if (scope.mode !== 'point' && scope.mode !== 'edge') throw new Error('Select an open chain of UV points or edges.')
  const chain = orderedUvChain(topology, scope, selection)
  const metric: UvPoint = [w, h]
  const first = chain[0].point, last = chain[chain.length - 1].point
  const span: [UvPoint, UvPoint] = [first, last]
  if (direction !== 'line') {
    const across = direction === 'u' ? 1 : 0
    if (keepEnds && first[across] !== last[across])
      throw new Error('The endpoints have different coordinates on the fixed axis.')
    const values = chain.map(({ point }) => point[across])
    const value = keepEnds ? first[across] : (Math.min(...values) + Math.max(...values)) / 2
    span[0] = across === 1 ? [first[0], value] : [value, first[1]]
    span[1] = across === 1 ? [last[0], value] : [value, last[1]]
  }
  if (Math.hypot((span[1][0] - span[0][0]) * w, (span[1][1] - span[0][1]) * h) <= 1e-9)
    throw new Error('The aligned endpoints would coincide.')

  const arc = [0]
  for (let i = 1; i < chain.length; i++) {
    const a = chain[i - 1].point, b = chain[i].point
    arc.push(arc[i - 1] + Math.hypot((a[0] - b[0]) * metric[0], (a[1] - b[1]) * metric[1]))
  }
  return new Map(chain.map((point, i) => {
    if (i === 0) return [point, span[0]]
    if (i === chain.length - 1) return [point, span[1]]
    const t = spacing === 'equal' ? i / (chain.length - 1) : arc[i] / arc[arc.length - 1]
    return [point, [span[0][0] + (span[1][0] - span[0][0]) * t, span[0][1] + (span[1][1] - span[0][1]) * t]]
  }))
}

/** Order the selected edges or the subgraph induced by selected point fans.
 * A closed cycle, disconnected components or a branch has no endpoint order. */
function orderedUvChain(topology: UvTopology, scope: UvTransformScope, selection: UvTransformSelection): UvTransformPoint[] {
  const neighbors = new Map(selection.points.map(point => [point, new Set<UvTransformPoint>()]))
  const ids = new Set(scope.ids)
  for (const edge of Array.from(topology.edges.values())) {
    if (scope.mode === 'edge' && !ids.has(edge.id)) continue
    for (const { from, to } of edge.uses) {
      const a = selection.byCorner.get(from.id), b = selection.byCorner.get(to.id)
      if (a && b && a !== b) { neighbors.get(a)!.add(b); neighbors.get(b)!.add(a) }
    }
  }
  const degrees = Array.from(neighbors)
  const ends = degrees.filter(([, links]) => links.size === 1)
  if (ends.length !== 2 || degrees.some(([, links]) => links.size < 1 || links.size > 2))
    throw new Error('Align requires one open UV chain with two endpoints and no branches.')
  const ordered = [ends[0][0]]
  for (let i = 0; i < ordered.length; i++) {
    const next = Array.from(neighbors.get(ordered[i])!).find(link => link !== ordered[i - 1])
    if (next) ordered.push(next)
  }
  if (ordered.length !== selection.points.length) throw new Error('Align requires one connected UV chain.')
  return ordered
}
