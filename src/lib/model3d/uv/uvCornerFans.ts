import { uvEdgeConnected, type UvCorner, type UvTopology } from './uvTopology'

/** Index explicit point owners and existing continuous corner fans. An
 * implicit link helps move all copies of a seam endpoint together. It never
 * connects detached cuts based on spatial proximity. Cached per operation. */
export class UvCornerFans {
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

  /** Find corners attached to this UV fan in stable traversal order. */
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
