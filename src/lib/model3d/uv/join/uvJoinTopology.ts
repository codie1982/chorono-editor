import type { UvPoint } from '../modelUvChannels'
import { uvEdgeConnected, type UvCorner, type UvEdge, type UvEdgeUse, type UvTopology } from '../uvTopology'

export type UvEdgePair = readonly [UvEdgeUse, UvEdgeUse]

/** Resolve geometrically corresponding sides in stable selected edge order. */
export function pairedUvEdges(topology: UvTopology, ids: readonly string[]): UvEdgePair[] {
  if (!ids.length) throw new Error('Select corresponding UV edges.')
  return Array.from(new Set(ids), id => {
    const edge = topology.edges.get(id)
    const [a, b] = edge?.uses ?? []
    if (!edge || edge.uses.length !== 2 || !a || !b || a.faceId === b.faceId || a.from.vertexId === a.to.vertexId
      || a.from.vertexId !== b.to.vertexId || a.to.vertexId !== b.from.vertexId)
      throw new Error(`Edge ${id} needs two oppositely wound faces on the same source edge.`)
    return [a, b]
  })
}

/** Index explicit point owners and existing continuous corner fans. An
 * implicit link helps move all copies of a seam endpoint together. It never
 * connects detached cuts based on spatial proximity. Cached per operation. */
export class UvJoinTopology {
  readonly owners = new Map<string, UvCorner[]>()
  readonly corners = new Map<string, UvCorner>()
  private readonly links = new Map<string, UvCorner[]>()
  private readonly fans = new Map<string, readonly UvCorner[]>()

  constructor(readonly source: UvTopology) {
    for (const face of Array.from(source.faces.values())) for (const corner of face.corners) {
      this.corners.set(corner.id, corner)
      const owners = this.owners.get(corner.pointId) ?? []
      if (!this.owners.has(corner.pointId)) this.owners.set(corner.pointId, owners)
      owners.push(corner)
    }
    for (const edge of Array.from(source.edges.values())) {
      if (source.cuts.has(edge.id) || !uvEdgeConnected(edge)) continue
      const [a, b] = edge.uses
      this.link(a.from, b.to)
      this.link(a.to, b.from)
    }
  }

  /** Find corners attached to this UV fan, with the requested corner first. */
  fan(start: UvCorner): readonly UvCorner[] {
    const cached = this.fans.get(start.id)
    if (cached) return cached
    const list = [start], seen = new Set([start.id]), seenPoints = new Set<string>()
    for (let at = 0; at < list.length; at++) {
      const corner = list[at]
      const linked = this.links.get(corner.id) ?? []
      const owners = seenPoints.has(corner.pointId) ? [] : this.owners.get(corner.pointId) ?? []
      seenPoints.add(corner.pointId)
      for (const member of [...linked, ...owners]) {
        if (seen.has(member.id)) continue
        seen.add(member.id)
        list.push(member)
      }
    }
    for (const corner of list) this.fans.set(corner.id, list)
    return list
  }

  /** Store one reciprocal adjacency across a continuous source half-edge. */
  private link(a: UvCorner, b: UvCorner) {
    for (const [first, second] of [[a, b], [b, a]]) {
      const links = this.links.get(first.id) ?? []
      if (!this.links.has(first.id)) this.links.set(first.id, links)
      links.push(second)
    }
  }
}

/** Check only affected UV fans after simulated ownership and seam changes.
 * Joined corners must form a single chain or cycle through paired UV edges.
 * Connectivity uses actual source ownership and both endpoint coordinates. */
export function assertManifoldWelds(topology: UvTopology, groups: readonly (readonly string[])[],
  resolved: (corner: UvCorner) => UvCorner, closed: ReadonlySet<string>) {
  const merged = new Set(groups.flat())
  const links = new Map(groups.flat().map(id => [id, new Set<string>()]))
  const link = (a: UvCorner, b: UvCorner) => {
    if (a.pointId !== b.pointId || !links.has(a.id) || !links.has(b.id)) return
    links.get(a.id)!.add(b.id)
    links.get(b.id)!.add(a.id)
  }
  for (const edge of Array.from(topology.edges.values())) {
    if (!edge.uses.some(({ from, to }) => merged.has(from.id) || merged.has(to.id))) continue
    if (edge.uses.length > 2) throw new Error(`Weld would create a nonmanifold UV fan at ${edge.id}.`)
    if (topology.cuts.has(edge.id) && !closed.has(edge.id)) continue
    const after = resolvedJoinEdge(edge, resolved)
    if (!uvEdgeConnected(after)) continue
    const [a, b] = after.uses
    link(a.from, b.to)
    link(a.to, b.from)
  }
  for (const members of groups) {
    const connected = new Set([members[0]]), queue = [members[0]]
    for (let i = 0; i < queue.length; i++) {
      const neighbors = links.get(queue[i])!
      if (neighbors.size > 2) throw new Error('Weld would branch a UV vertex fan.')
      for (const id of Array.from(neighbors)) if (!connected.has(id)) {
        connected.add(id)
        queue.push(id)
      }
    }
    if (connected.size !== members.length) throw new Error('Weld would disconnect a UV vertex fan. Join its corresponding boundary edges together.')
  }
}

/** Replace authored U/V and effective point ownership for an edge probe. */
export function resolvedJoinEdge(edge: UvEdge, resolve: (corner: UvCorner) => UvCorner): UvEdge {
  return { ...edge, uses: edge.uses.map(use => ({ ...use, from: resolve(use.from), to: resolve(use.to) })) }
}

/** Compare UV coordinates without ever inferring point ownership from them. */
export function closeUvJoinPoints([u, v]: UvPoint, [x, y]: UvPoint, tolerance = 1e-7): boolean {
  return Math.abs(u - x) <= tolerance && Math.abs(v - y) <= tolerance
}
