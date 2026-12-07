import { Vector3 } from 'three'
import type { PolyStage } from '../stack/polyStackSource'
import type { MeshHalfEdge, MeshSnapshot } from './meshSnapshot'
import { meshConnectivity } from './meshConnectivity'
import { retainPolyUvCorners } from './retainPolyUvCorners'
import { appendSurfacePatch, type SurfacePatchFace } from './meshSurfacePatch'
import { bridgeSelectionMatches, selectedBoundaryLoops } from './boundaryEditTargets'

export type BridgeMode = 'edge' | 'border' | 'polygon'

/** B02 bridge two open edges or equal-arity disjoint boundary loops. Face mode
 * first opens selected interior caps and protects their authored UV constraints.
 * Winding follows the retained adjacent faces. The shortest cyclic pairing is
 * chosen in local metres, with an optional signed whole-vertex twist offset.
 * One segment, all input vertices retained. Crossings reject atomically. */
export function bridgeFaces(input: PolyStage, mode: BridgeMode, ids: readonly string[], twist: number, operation: string): PolyStage {
  if (!bridgeSelectionMatches(input.mesh, mode, ids)) throw new Error(mode === 'edge' ? 'Bridge requires two separate open edges.'
    : mode === 'border' ? 'Bridge requires two separate open loops with the same edge count.'
      : 'Bridge requires two separate interior faces with the same edge count.')
  if (mode === 'edge') {
    const [a, b] = ids.map(id => input.mesh.halfEdges.find(half => half.edgeId === id)!)
    return appendSurfacePatch(input, [], [{ role: 'bridge', vertices: [a.to, a.from, b.to, b.from], parent: a.faceId,
      uv: [[1, 0], [0, 0], [0, 1], [1, 1]] }], operation, 'Bridge Edges')
  }
  const stage = mode === 'polygon' ? openBridgeFaces(input, ids) : input
  const edgeIds = mode === 'polygon' ? input.mesh.halfEdges.filter(half => ids.includes(half.faceId)).map(half => half.edgeId) : ids
  const loops = selectedBoundaryLoops(stage.mesh, edgeIds)
  if (loops?.length !== 2 || loops[0].length !== loops[1].length) throw new Error('Bridge needs two separate loops after opening the selected faces.')
  const [a, b] = loops
  const paired = bridgePairing(stage.mesh, a, b, twist)
  const count = a.length
  const patches: SurfacePatchFace[] = a.map((side, i) => {
    const next = (i + 1) % count, start = i / count, end = (i + 1) / count
    return { role: side.edgeId, vertices: [side.to, side.from, paired[i], paired[next]], parent: side.faceId,
      uv: [[end, 0], [start, 0], [start, 1], [end, 1]] }
  })
  return appendSurfacePatch(stage, [], patches, operation, mode === 'polygon' ? 'Bridge Faces' : 'Bridge Borders')
}

/** Remove interior cap faces without discarding surviving vertex/edge or UV
 * ownership. Authored pins and packing constraints on removed faces reject. */
function openBridgeFaces(input: PolyStage, ids: readonly string[]): PolyStage {
  const removed = new Set(ids), source = input.mesh
  const mesh = { ...source, ...meshConnectivity(source.vertices, source.faces.filter(face => !removed.has(face.id)), source.edges) }
  const uv = retainPolyUvCorners(input.uv, source, mesh)
  const faceSlots = Object.fromEntries(Object.entries(input.faceSlots).filter(([face]) => !removed.has(face)))
  return { ...input, mesh, uv, faceSlots }
}

/** Minimize total squared distance after enforcing the boundary orientation.
 * Canonical loop order breaks ties. Twist offsets the best cyclic match. */
function bridgePairing(mesh: MeshSnapshot, a: readonly MeshHalfEdge[], b: readonly MeshHalfEdge[], twist: number): string[] {
  const points = new Map(mesh.vertices.map(({ id, position: p }) => [id, new Vector3(p.x, p.y, p.z)]))
  const right = b.map(half => half.from).reverse(), count = right.length
  let best = 0, cost = Infinity
  for (let shift = 0; shift < count; shift++) {
    const next = a.reduce((sum, half, i) => sum + points.get(half.from)!.distanceToSquared(points.get(right[(i + shift) % count])!), 0)
    if (next < cost) { cost = next; best = shift }
  }
  const offset = ((best + twist) % count + count) % count
  return right.map((_, i) => right[(i + offset) % count])
}
