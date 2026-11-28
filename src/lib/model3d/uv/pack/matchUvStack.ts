import type { UvPosition } from '../uvProjection'
import { uvEdgeConnected, type UvFace, type UvTopology } from '../uvTopology'
import type { UvStackFaceMatch } from './uvPackGroups'

type Frame = (point: UvPosition) => UvPosition

/** Find an orientation-preserving whole-chart correspondence. Candidate
 * seed faces/rotations follow source order. The connected face walk validates
 * edge topology, vertex identity and rigid rest-space shape in one frame. */
export function matchUvStack(topology: UvTopology, master: readonly string[], member: readonly string[]): readonly UvStackFaceMatch[] | undefined {
  if (master.length !== member.length) return undefined
  const seed = topology.faces.get(master[0])!
  for (const id of member) {
    const face = topology.faces.get(id)!
    if (face.corners.length !== seed.corners.length) continue
    for (let shift = 0; shift < face.corners.length; shift++) {
      const matches = walkStackPair(topology, master.length, { master: seed.id, member: id, shift })
      if (matches) return matches
    }
  }
}

/** Check that stored source-polygon correspondences still hold, including
 * geometry, join order and exact membership. No search is used on reopen. */
export function validUvStackMatching(topology: UvTopology, matches: readonly UvStackFaceMatch[]): boolean {
  if (!matches.length) return false
  const current = walkStackPair(topology, matches.length, matches[0])
  if (!current) return false
  const byMaster = new Map(current.map(match => [match.master, match]))
  return matches.every(({ master, member, shift }) => {
    const match = byMaster.get(master)
    return match?.member === member && match.shift === shift
  })
}

/** Traverse paired continuous edges, retaining consistent vertex and face
 * identity. Reversed face winding and disconnected charts cannot match. */
function walkStackPair(topology: UvTopology, count: number, seed: UvStackFaceMatch): readonly UvStackFaceMatch[] | undefined {
  const first = topology.faces.get(seed.master), second = topology.faces.get(seed.member)
  if (!first || !second || first.corners.length !== second.corners.length || seed.shift >= second.corners.length) return undefined
  const a = first.corners.map(corner => corner.position)
  const b = a.map((_, i) => second.corners[(i + seed.shift) % a.length].position)
  const frame = rigidStackFrames(a, b)
  if (!frame) return undefined
  const forward = new Map<string, string>(), reverse = new Map<string, string>()
  const matches = [seed], mapped = new Map([[seed.master, seed]]), members = new Set([seed.member])
  for (let at = 0; at < matches.length; at++) {
    const { master, member, shift } = matches[at]
    const source = topology.faces.get(master)!, target = topology.faces.get(member)!
    const n = source.corners.length
    if (n !== target.corners.length) return undefined
    for (let i = 0; i < n; i++) {
      const j = (i + shift) % n, ca = source.corners[i], cb = target.corners[j]
      if (!pairVertex(forward, reverse, ca.vertexId, cb.vertexId) || !frame(ca.position, cb.position)) return undefined
      const sourceEdge = source.edges[i], targetEdge = target.edges[j]
      const nextA = stackNeighbor(topology, source, sourceEdge), nextB = stackNeighbor(topology, target, targetEdge)
      if (!nextA && !nextB) continue
      if (!nextA || !nextB || nextA.edges.length !== nextB.edges.length) return undefined
      const k = nextA.edges.length
      const nextShift = (nextB.edges.indexOf(targetEdge) - nextA.edges.indexOf(sourceEdge) + k) % k
      const existing = mapped.get(nextA.id)
      if (existing) {
        if (existing.member !== nextB.id || existing.shift !== nextShift) return undefined
      } else {
        if (members.has(nextB.id) || matches.length >= count) return undefined
        const next = { master: nextA.id, member: nextB.id, shift: nextShift }
        mapped.set(nextA.id, next)
        members.add(nextB.id)
        matches.push(next)
      }
    }
  }
  return matches.length === count ? matches : undefined
}

/** Enforce a bijection of source vertices without welding UV points. */
function pairVertex(a: Map<string, string>, b: Map<string, string>, first: string, second: string): boolean {
  if (a.has(first) || b.has(second)) return a.get(first) === second && b.get(second) === first
  a.set(first, second); b.set(second, first)
  return true
}

/** Follow the same continuous-edge policy as UV island discovery. */
function stackNeighbor(topology: UvTopology, face: UvFace, edgeId: string): UvFace | undefined {
  const edge = topology.edges.get(edgeId)!
  if (topology.cuts.has(edgeId) || !uvEdgeConnected(edge)) return undefined
  const opposite = edge.uses.find(use => use.faceId !== face.id)
  return opposite && topology.faces.get(opposite.faceId)
}

/** Compare points in two right-handed seed frames. Translation and rigid
 * rotation disappear; bend, scale, shear and reflection of nonplanar
 * geometry change the coordinates. Tolerance is relative to the seed span. */
function rigidStackFrames(a: readonly UvPosition[], b: readonly UvPosition[]): ((a: UvPosition, b: UvPosition) => boolean) | undefined {
  const span = Math.max(...a.map(point => Math.hypot(...difference(point, a[0]))))
  for (let i = 2; i < a.length; i++) {
    const left = stackFrame(a[0], a[1], a[i]), right = stackFrame(b[0], b[1], b[i])
    if (!left || !right) continue
    const tolerance = Math.max(1e-10, span * 1e-5)
    return (p, q) => Math.hypot(...difference(left(p), right(q))) <= tolerance
  }
}

/** Orthonormal frame on a nondegenerate oriented triangle. */
function stackFrame(a: UvPosition, b: UvPosition, c: UvPosition): Frame | undefined {
  const edge = difference(b, a), other = difference(c, a), span = Math.hypot(...edge)
  if (!(span > 0)) return undefined
  const x: UvPosition = [edge[0] / span, edge[1] / span, edge[2] / span]
  const normal = cross(x, other), height = Math.hypot(...normal)
  if (!(height > Math.max(span, Math.hypot(...other)) * 1e-10)) return undefined
  const z: UvPosition = [normal[0] / height, normal[1] / height, normal[2] / height], y = cross(z, x)
  return point => {
    const d = difference(point, a)
    return [dot(d, x), dot(d, y), dot(d, z)]
  }
}

/** Fixed three-component helpers keep rigid-frame calculations independent of Three. */
function difference(a: UvPosition, b: UvPosition): UvPosition { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
function dot(a: UvPosition, b: UvPosition): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
function cross(a: UvPosition, b: UvPosition): UvPosition {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
