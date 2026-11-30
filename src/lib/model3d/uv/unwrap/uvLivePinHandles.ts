import type { UvPin, UvPoint } from '../modelUvChannels'
import { uvEdgeConnected, type UvCorner, type UvTopology } from '../uvTopology'

export interface LiveUvPinHandle {
  readonly id: string
  readonly pointId: string
  readonly pinIds: readonly string[]
  readonly faceIds: readonly string[]
  readonly target: UvPoint
  readonly hard: boolean
}

/** Find editable pin handles in the active channel. A source UV point and
 * connected corner copies of the same solved vertex can share a target.
 * Marked seams, applied cuts and independent UV copies keep separate handles. */
export function uvLivePinHandles(topology: UvTopology, pins: Readonly<Record<string, UvPin>>): readonly LiveUvPinHandle[] {
  if (!Object.keys(pins).length) return []
  const roots = new Map<string, string>(), corners = new Map<string, { corner: UvCorner; face: string }>()
  const points = new Map<string, string>()
  for (const face of Array.from(topology.faces.values())) for (const corner of face.corners) {
    corners.set(corner.id, { corner, face: face.id })
    const first = points.get(corner.pointId)
    roots.set(corner.id, first ?? corner.id)
    if (!first) points.set(corner.pointId, corner.id)
  }
  const root = (id: string) => {
    let parent = roots.get(id)!
    while (parent !== id) {
      const next = roots.get(parent)!
      roots.set(id, next)
      id = parent
      parent = next
    }
    return id
  }
  for (const edge of Array.from(topology.edges.values())) {
    if (topology.seams.has(edge.id) || topology.cuts.has(edge.id) || !uvEdgeConnected(edge)) continue
    const [a, b] = edge.uses
    roots.set(root(a.from.id), root(b.to.id))
    roots.set(root(a.to.id), root(b.from.id))
  }
  const groups = new Map<string, { id: string; pointId: string; pinIds: string[]; islands: Set<string>; target: UvPoint; hard: boolean }>()
  for (const [id, pin] of Object.entries(pins)) {
    const ref = corners.get(id)
    if (!ref) continue
    const key = `${root(id)}/${pin.uv.join(',')}`
    const island = topology.faceIsland.get(ref.face) ?? ref.face
    const group = groups.get(key)
    if (group) {
      group.pinIds.push(id)
      group.islands.add(island)
      group.hard ||= pin.weight === undefined
    } else groups.set(key, { id, pointId: ref.corner.pointId, pinIds: [id], islands: new Set([island]), target: pin.uv, hard: pin.weight === undefined })
  }
  return Array.from(groups.values(), ({ islands, ...group }) => ({
    ...group, faceIds: Array.from(islands).flatMap(island => topology.islands.get(island) ?? [island]),
  }))
}
