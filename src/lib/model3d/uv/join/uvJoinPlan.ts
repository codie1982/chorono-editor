import type { UvPoint, UvPin } from '../modelUvChannels'
import type { UvCornerJoin } from '../uvCornerEdit'
import { uvEdgeConnected, type UvCorner, type UvTopology } from '../uvTopology'
import { signedUvDoubleArea, validateUnwrappedUv, type UvLayoutTriangle } from '../unwrap/validateUvLayout'
import { assertManifoldWelds, closeUvJoinPoints, resolvedJoinEdge, type UvJoinTopology } from './uvJoinTopology'

export interface UvJoinPlan {
  readonly corners: Readonly<Record<string, UvPoint>>
  readonly cuts: readonly string[]
  readonly join?: UvCornerJoin
  readonly edgeCount: number
}

export interface UvJoinTarget {
  readonly members: readonly UvCorner[]
  readonly uv: UvPoint
}

/** Create a one-step UV patch after validating exact pins, winding, overlap
 * and the resulting vertex fans. Unrelated UV islands are left untouched. */
export function finishUvJoin(topology: UvJoinTopology, targets: readonly UvJoinTarget[], moved: ReadonlyMap<string, UvPoint>,
  pins: Readonly<Record<string, UvPin>>, edgeIds: readonly string[], merge: boolean, exact = false): UvJoinPlan {
  const coordinates: Record<string, UvPoint> = Object.fromEntries(moved)
  const ownership = new Map<string, string>(), merged: string[][] = []
  const changedPoints = new Set(Array.from(moved.keys(), id => topology.corners.get(id)?.pointId))
  for (const { members, uv } of targets) {
    const first = members[0]
    if (members.some(corner => corner.vertexId !== first.vertexId || ownership.has(corner.id)))
      throw new Error('UV joining requires unambiguous corners of one source vertex.')
    const hard = members.flatMap(({ id }) => pins[id] && pins[id].weight === undefined ? [pins[id].uv] : [])
    const target = hard[0] ?? uv
    if (hard.some(pin => !closeUvJoinPoints(pin, target, 0)) || exact && !closeUvJoinPoints(uv, target, 0))
      throw new Error('UV joining has conflicting hard pin targets.')
    const ids = members.map(({ id }) => id)
    const points = new Set(members.map(corner => corner.pointId))
    const changesOwnership = merge && points.size > 1
    if (changesOwnership) merged.push(ids)
    for (const corner of members) {
      if (changesOwnership || !closeUvJoinPoints(target, corner.uv, 0)) coordinates[corner.id] = target
      else delete coordinates[corner.id]
      if (merge) ownership.set(corner.id, `join:${first.id}`)
      changedPoints.add(corner.pointId)
    }
  }

  const resolved = (corner: UvCorner): UvCorner => ({ ...corner, uv: coordinates[corner.id] ?? corner.uv,
    pointId: ownership.get(corner.id) ?? corner.pointId })
  const source = topology.source
  const edgeSelection = new Set(edgeIds), closed = new Set<string>()
  if (merge) for (const edge of Array.from(source.edges.values())) {
    if (edge.uses.length !== 2 || !edge.uses.some(({ from, to }) => ownership.has(from.id) || ownership.has(to.id))) continue
    const after = resolvedJoinEdge(edge, resolved), [a, b] = after.uses
    if (uvEdgeConnected(after) && (edgeSelection.has(edge.id) || (a.from.pointId === b.to.pointId && a.to.pointId === b.from.pointId)))
      closed.add(edge.id)
  }
  if (merge && edgeIds.some(id => !closed.has(id))) throw new Error('The selected UV boundaries could not be joined.')
  assertManifoldWelds(source, merged, resolved, closed)

  for (const [id, uv] of Object.entries(coordinates)) {
    const pin = pins[id]
    if (pin && pin.weight === undefined) {
      if (!closeUvJoinPoints(uv, pin.uv, 0)) throw new Error('UV joining would move a hard pin.')
    }
  }
  validateJoinLayout(source, changedPoints, resolved)
  const cuts = merge ? [] : Array.from(edgeSelection)
  const join = merge ? { groups: merged, closeEdges: Array.from(closed) } : undefined
  return { corners: coordinates, cuts, join, edgeCount: merge ? closed.size : cuts.length }
}

/** Validate whole affected islands using their original coherent winding.
 * Existing overlaps on independent, unedited islands are outside this edit. */
function validateJoinLayout(topology: UvTopology, points: ReadonlySet<string | undefined>, resolve: (corner: UvCorner) => UvCorner) {
  const affected = new Set(Array.from(topology.faces.values()).filter(face => face.corners.some(c => points.has(c.pointId)))
    .map(face => topology.faceIsland.get(face.id)!))
  const orientations = new Map<string, 1 | -1>(), triangles: UvLayoutTriangle[] = []
  for (const face of Array.from(topology.faces.values())) {
    const island = topology.faceIsland.get(face.id)!
    if (!affected.has(island)) continue
    const [first, ...rest] = face.corners
    for (let i = 0; i + 1 < rest.length; i++) {
      const b = rest[i], c = rest[i + 1]
      const area = signedUvDoubleArea([first.uv, b.uv, c.uv])
      const sign = area < 0 ? -1 : 1
      const orientation = orientations.get(island) ?? sign
      if (sign !== orientation || area === 0) throw new Error(`Island ${island} contains a folded or collapsed face.`)
      orientations.set(island, orientation)
      triangles.push({ faceId: face.id, uv: [resolve(first).uv, resolve(b).uv, resolve(c).uv], orientation })
    }
  }
  validateUnwrappedUv(triangles)
}
