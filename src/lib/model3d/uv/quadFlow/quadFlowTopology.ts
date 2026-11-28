import type { UvFace, UvTopology } from '../uvTopology'
import { validateVertexFans, type UvChartJoin } from '../unwrap/uvDiskCharts'

export interface QuadFlowSide {
  readonly index: number
  readonly key: string
  readonly edgeId: string
  readonly length: number
  neighbor?: { readonly face: QuadFlowFace; readonly index: number }
}
export interface QuadFlowFace {
  readonly source: UvFace
  readonly sides: readonly QuadFlowSide[]
}

/** Build traversable directed quad sides without using existing UV alignment.
 * Marked seams and cuts split traversal. Lengths use mesh-local geometry
 * and linked sides must have opposite source winding. */
export function quadFlowTopology(topology: UvTopology, ids: readonly string[]) {
  const selected = Array.from(new Set(ids), id => {
    const face = topology.faces.get(id)
    if (!face) throw new Error(`Quad Flow face ${id} is unavailable.`)
    if (face.corners.length !== 4) throw new Error(`Face ${id} has ${face.corners.length} corners. Quad Flow requires selected quads.`)
    if (new Set(face.corners.map(corner => corner.vertexId)).size !== 4) throw new Error(`Quad ${id} has repeated vertices.`)
    return face
  })
  validateVertexFans(topology, selected)
  const faces = new Map(selected.map((source): [string, QuadFlowFace] => [source.id, {
    source, sides: source.edges.map((edgeId, index) => {
      const a = source.corners[index].position, b = source.corners[(index + 1) % 4].position
      const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      if (!(Number.isFinite(length) && length > 0)) throw new Error(`Quad Flow edge ${edgeId} has zero or invalid length.`)
      return { index, key: source.corners[index].id, edgeId, length }
    }),
  }]))
  const joins: UvChartJoin[] = [], seams: UvChartJoin[] = []
  const visited = new Set<string>()
  for (const face of Array.from(faces.values())) for (const side of face.sides) {
    if (visited.has(side.edgeId)) continue
    visited.add(side.edgeId)
    const [a, b] = topology.edges.get(side.edgeId)!.uses
    if (!b) continue
    const left = faces.get(a.faceId), right = faces.get(b.faceId)
    if (!left || !right || topology.cuts.has(side.edgeId)) continue
    const join: UvChartJoin = { id: side.edgeId, uses: [a, b] }
    if (topology.seams.has(side.edgeId)) { seams.push(join); continue }
    const first = left.source.edges.indexOf(side.edgeId), second = right.source.edges.indexOf(side.edgeId)
    left.sides[first].neighbor = { face: right, index: second }
    right.sides[second].neighbor = { face: left, index: first }
    joins.push(join)
  }
  return { faces, joins, seams }
}

/** A closed regular quad fan has four sectors. A seam or a selection
 * boundary opens that fan and allows it to terminate the propagated grid. */
export function assertRegularQuadFans(faces: readonly QuadFlowFace[]): void {
  const selected = new Set(faces.map(face => face.source.id))
  const fans = new Map<string, { count: number; open: boolean }>()
  for (const { source, sides } of faces) source.corners.forEach(({ vertexId }, i) => {
    const fan = fans.get(vertexId) ?? { count: 0, open: false }
    const incoming = sides[(i + 3) % 4].neighbor?.face.source.id
    const outgoing = sides[i].neighbor?.face.source.id
    if (!incoming || !outgoing || !selected.has(incoming) || !selected.has(outgoing)) fan.open = true
    fan.count++
    fans.set(vertexId, fan)
  })
  for (const [vertex, { count, open }] of Array.from(fans))
    if (!open && count !== 4) throw new Error(`Quad Flow pole at ${vertex} has ${count} quads. Open the fan with a seam or reduce the selection.`)
}

/** Measure opposite-side rings across the selected quads. Shared geometric
 * edges count once in each ring. Separate seam sides have independent rings. */
export function quadEdgeRingLengths(faces: readonly QuadFlowFace[]): ReadonlyMap<string, number> {
  const lengths = new Map<string, number>()
  for (const face of faces) for (const side of face.sides) {
    if (lengths.has(side.key)) continue
    const queue = [{ face, side }], seen = new Set([side.key]), edges = new Map<string, number>()
    for (let i = 0; i < queue.length; i++) {
      const { face: owner, side: current } = queue[i]
      edges.set(current.edgeId, current.length)
      const opposite = owner.sides[(current.index + 2) % 4]
      if (!seen.has(opposite.key)) {
        seen.add(opposite.key)
        queue.push({ face: owner, side: opposite })
      }
      const twin = current.neighbor
      if (twin) {
        const shared = twin.face.sides[twin.index]
        if (!seen.has(shared.key)) {
          seen.add(shared.key)
          queue.push({ face: twin.face, side: shared })
        }
      }
    }
    const mean = Array.from(edges.values()).reduce((sum, length) => sum + length, 0) / edges.size
    for (const { side: member } of queue) lengths.set(member.key, mean)
  }
  return lengths
}
