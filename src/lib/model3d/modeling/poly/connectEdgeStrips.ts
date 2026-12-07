import { Vector3 } from 'three'
import type { PolyStage } from '../stack/polyStackSource'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { meshConnectivity } from './meshConnectivity'
import type { MeshCorner, MeshEdge } from './meshSnapshot'
import type { edgeConnectTargets } from './edgeConnectTargets'
import { splitEdgeUvSource, type EdgeSplitCorner } from './splitEdgeUvSource'

/** E01 multi-cut profile. A selected edge shares k positions at i/(k+1) across
 * its incident faces. In a quad, opposite wound edges pair in reverse order.
 * Original face ownership follows its first half-edge. Corner data remains
 * face-local and existing UV seams/cuts follow all subdivided segments. The
 * caller validates the closed budgets and strictly convex planar cut faces. */
export function connectEdgeStrips(input: PolyStage, targets: NonNullable<ReturnType<typeof edgeConnectTargets>>,
  positions: ReadonlyMap<string, Vector3>, count: number, operation: string): PolyStage {
  const source = input.mesh, cuts = new Map(targets.cuts.map(({ face, corners }) => [face.id, corners]))
  const slots = Array.from({ length: count }, (_, index) => index)
  const key = (...parts: (string | number)[]) => JSON.stringify(parts)
  const ids = (prefix: string, roles: readonly string[], reserved: readonly string[]) =>
    generatedPolyIds('poly-connect-strip-v1', operation, prefix, roles, reserved)
  const vertices = ids('v', targets.edges.flatMap(edge => slots.map(index => key(edge.id, index))), source.vertices.map(vertex => vertex.id))
  const split = new Map(targets.edges.map(edge => [edge.id, slots.map(index => vertices.get(key(edge.id, index))!)]))
  const added = targets.edges.flatMap(edge => split.get(edge.id)!.map((id, index) => {
    const p = positions.get(edge.vertices[0])!.clone().lerp(positions.get(edge.vertices[1])!, (index + 1) / (count + 1))
    return { id, position: { x: p.x, y: p.y, z: p.z } }
  }))
  const cornerIds = ids('h', Array.from(targets.edgeByHalf.keys()).flatMap(half => slots.map(index => key(half, index))), source.halfEdges.map(half => half.id))
  const edges = new Map(targets.edges.map(edge => [edge.id, edge]))
  const samples = new Map<string, EdgeSplitCorner>()
  const plans = source.faces.map(face => {
    const partsByHalf = new Map<string, MeshCorner[]>()
    const loop = face.corners.flatMap((corner, i) => {
      const edgeId = targets.edgeByHalf.get(corner.halfEdgeId)
      if (!edgeId) return [corner]
      const edge = edges.get(edgeId)!, next = face.corners[(i + 1) % face.corners.length]
      const along = edge.vertices[0] === corner.vertexId
      const points = slots.map(index => {
        const j = along ? index : count - 1 - index, vertexId = split.get(edgeId)![j]
        const t = (index + 1) / (count + 1), id = cornerIds.get(key(corner.halfEdgeId, index))!
        const normal = new Vector3(corner.normal.x, corner.normal.y, corner.normal.z).lerp(next.normal, t)
        if (normal.lengthSq() < 1e-20) normal.copy(corner.normal)
        normal.normalize()
        samples.set(id, { id, a: corner.halfEdgeId, b: next.halfEdgeId, t, edgeId, vertexId })
        return { halfEdgeId: id, vertexId, uv: [corner.uv[0] + (next.uv[0] - corner.uv[0]) * t, corner.uv[1] + (next.uv[1] - corner.uv[1]) * t] as const,
          normal: { x: normal.x, y: normal.y, z: normal.z } }
      })
      partsByHalf.set(corner.halfEdgeId, points)
      return [corner, ...points]
    })
    const cut = cuts.get(face.id)
    if (!cut) return { face, parts: [loop], retained: 0 }
    const a = partsByHalf.get(cut[0].halfEdgeId)!.map(corner => loop.indexOf(corner))
    const b = partsByHalf.get(cut[1].halfEdgeId)!.map(corner => loop.indexOf(corner)).reverse()
    const parts = [[...loop.slice(b[0]), ...loop.slice(0, a[0] + 1)],
      ...slots.slice(1).map(i => [loop[a[i - 1]], loop[a[i]], loop[b[i]], loop[b[i - 1]]]),
      loop.slice(a[count - 1], b[count - 1] + 1)]
    return { face, parts, retained: parts.findIndex(part => part.some(corner => corner.halfEdgeId === face.outerHalfEdgeId)) }
  })
  const childIds = ids('f', plans.flatMap(({ face, parts, retained }) => parts.flatMap((_, index) =>
    index === retained ? [] : [key(face.id, index)])), source.faces.map(face => face.id))
  const newCorners = ids('h', plans.flatMap(({ face, parts }) => parts.length === 1 ? [] : parts.flatMap((part, index) =>
    part.flatMap(corner => samples.has(corner.halfEdgeId) ? [key(face.id, index, corner.halfEdgeId)] : []))),
    [...source.halfEdges.map(half => half.id), ...Array.from(samples.keys())])
  const parents = new Map<string, string>(), mapped: EdgeSplitCorner[] = []
  const faces = plans.flatMap(({ face, parts, retained }) => parts.map((part, index) => {
    const id = index === retained ? face.id : childIds.get(key(face.id, index))!
    if (id !== face.id) parents.set(id, face.id)
    const corners = part.map(corner => {
      const sample = samples.get(corner.halfEdgeId)
      if (!sample) return corner
      const halfEdgeId = parts.length === 1 ? corner.halfEdgeId : newCorners.get(key(face.id, index, corner.halfEdgeId))!
      mapped.push({ ...sample, id: halfEdgeId })
      return { ...corner, halfEdgeId }
    })
    if (id !== face.id) return { id, outerHalfEdgeId: corners[0].halfEdgeId, corners }
    const first = corners.findIndex(corner => corner.halfEdgeId === face.outerHalfEdgeId)
    return { ...face, corners: [...corners.slice(first), ...corners.slice(0, first)] }
  }))
  const edgeRole = (pair: readonly string[]) => key(...[...pair].sort())
  const known = new Set(source.edges.map(edge => edgeRole(edge.vertices)))
  const nextEdges = new Map<string, MeshEdge['vertices']>()
  for (const face of faces) face.corners.forEach((corner, index) => {
    const pair = [corner.vertexId, face.corners[(index + 1) % face.corners.length].vertexId] as const, role = edgeRole(pair)
    if (!known.has(role)) nextEdges.set(role, pair)
  })
  const edgeIds = ids('e', Array.from(nextEdges.keys()), source.edges.map(edge => edge.id))
  const mesh = { ...source, ...meshConnectivity([...source.vertices, ...added], faces, [...source.edges,
    ...Array.from(nextEdges, ([role, vertices]) => ({ id: edgeIds.get(role)!, vertices, halfEdgeIds: [] }))]) }
  meshSnapshotToEditableSource(mesh)
  const uv = splitEdgeUvSource(input, mesh, mapped, split, { stageId: operation, namespace: 'poly-connect-strip-uv-v1', tool: 'Connect', faceParents: parents })
  assertPrimitiveUvSource(uv, mesh)
  const faceSlots = { ...input.faceSlots }, faceDomain = input.faceDomain && { ...input.faceDomain, parents: new Map(input.faceDomain.parents) }
  parents.forEach((parent, child) => {
    const slot = input.faceSlots[parent], domain = input.faceDomain?.parents.get(parent)
    if (slot !== undefined) faceSlots[child] = slot
    if (domain !== undefined) faceDomain?.parents.set(child, domain)
  })
  const mask = input.mask && new Set(input.mask)
  if (mask) for (const edge of targets.edges) if (edge.vertices.every(vertex => mask.has(vertex))) split.get(edge.id)!.forEach(id => mask.add(id))
  return { ...input, mesh, uv, faceSlots, mask: mask ? Array.from(mask) : null, ...(faceDomain && { faceDomain }) }
}
