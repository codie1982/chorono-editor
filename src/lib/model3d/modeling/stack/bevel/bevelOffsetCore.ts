import { Vector3 } from 'three'
import type { MeshFace } from '../../poly/meshSnapshot'
import { meshConnectivity } from '../../poly/meshConnectivity'
import { generatedPolyIds } from '../generatedPolyIds'
import type { bevelSupportFacets } from './bevelSupportFacets'

type Facets = NonNullable<ReturnType<typeof bevelSupportFacets>>

interface OffsetPlane {
  readonly face: MeshFace
  readonly normal: Vector3
  readonly distance: number
  readonly vertexIds: ReadonlySet<string>
}

interface CorePoint { readonly key: string; readonly point: Vector3; readonly planes: readonly number[]; readonly parent: string }

/** Enumerate the inward-offset polyhedron in a translated metre frame.
 * Every feasible triple intersection is one core vertex. Concurrent planes
 * share one ID through their complete active-plane set. Require each new
 * junction to descend from a single original junction. Facet loss, feature
 * collapse or a width that makes unrelated junctions meet fails atomically. */
export function bevelOffsetCore(support: Facets, width: number, stageId: string) {
  const { mesh, positions, normals } = support, origin = positions.get(mesh.vertices[0].id)!
  const planes: OffsetPlane[] = [...mesh.faces].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(face => {
    const normal = normals.get(face.id)!, q = positions.get(face.corners[0].vertexId)!
    return { face, normal, distance: normal.dot(q.clone().sub(origin)) - width, vertexIds: new Set(face.corners.map(corner => corner.vertexId)) }
  })
  const count = planes.length
  if (count * count * (count - 1) * (count - 2) / 6 > 2_000_000) throw new Error('Bevel exceeds the offset-plane intersection budget.')
  const tolerance = Math.max(1e-10, support.epsilon * .1)
  const candidates = intersectOffsetPlanes(planes, tolerance)
  const keys = candidates.map(candidate => candidate.key)
  const vertexIds = generatedPolyIds('poly-bevel-core-v1', stageId, 'v', keys, mesh.vertices.map(vertex => vertex.id))
  const vertices = candidates.map(({ point, key }) => ({ id: vertexIds.get(key)!, position: xyz(point.clone().add(origin)) }))
  const miterOrigins = new Map(candidates.map(({ key, parent }) => [vertexIds.get(key)!, positions.get(parent)!]))
  const vertexParents = new Map(candidates.map(({ key, parent }) => [vertexIds.get(key)!, parent]))

  const extraCorners: string[] = [], perFace = planes.map(({ face, normal }, index) => {
    const points = candidates.filter(candidate => candidate.planes.includes(index))
    if (points.length < 3) throw new Error('Bevel width removes a supporting facet. Reduce Width.')
    const middle = points.reduce((sum, { point }) => sum.add(point), new Vector3()).multiplyScalar(1 / points.length)
    const u = points[0].point.clone().sub(middle).normalize(), v = normal.clone().cross(u)
    const angle = ({ point }: CorePoint) => { const delta = point.clone().sub(middle); return Math.atan2(delta.dot(v), delta.dot(u)) }
    const ordered = points.map(point => ({ point, angle: angle(point) })).sort((a, b) => a.angle - b.angle).map(({ point }) => point)
    const inherited = new Set<string>()
    const corners = ordered.map(point => {
      const base = face.corners.find(corner => corner.vertexId === point.parent)!
      const role = JSON.stringify([face.id, point.key])
      const retain = !inherited.has(base.halfEdgeId)
      inherited.add(base.halfEdgeId)
      if (!retain) extraCorners.push(role)
      return { base, vertexId: vertexIds.get(point.key)!, role, retain }
    })
    return { id: face.id, corners }
  })
  const cornerIds = generatedPolyIds('poly-bevel-core-v1', stageId, 'h', extraCorners, mesh.halfEdges.map(half => half.id))
  const faces = perFace.map(({ id, corners: plans }) => {
    const corners = plans.map(({ base, vertexId, role, retain }) => ({ ...base, vertexId, halfEdgeId: retain ? base.halfEdgeId : cornerIds.get(role)! }))
    return { id, corners, outerHalfEdgeId: corners[0].halfEdgeId }
  })
  return { mesh: meshConnectivity(vertices, faces), miterOrigins, vertexParents }
}

/** Solve n·x=b for triples with a dimensionless determinant above 1e-10.
 * Discard infeasible intersections and retain the most stable triple when
 * more than three offset planes meet within the local-metre tolerance. */
function intersectOffsetPlanes(planes: readonly OffsetPlane[], tolerance: number): readonly CorePoint[] {
  const candidates = new Map<string, { key: string; point: Vector3; planes: number[]; determinant: number }>()
  const cross = new Vector3(), bc = new Vector3(), ca = new Vector3(), p = new Vector3()
  for (let i = 0; i < planes.length - 2; i++) for (let j = i + 1; j < planes.length - 1; j++) {
    const a = planes[i], b = planes[j]
    cross.crossVectors(a.normal, b.normal)
    for (let k = j + 1; k < planes.length; k++) {
      const c = planes[k], det = cross.dot(c.normal), strength = Math.abs(det)
      if (strength < 1e-10) continue
      p.copy(bc.crossVectors(b.normal, c.normal)).multiplyScalar(a.distance)
        .addScaledVector(ca.crossVectors(c.normal, a.normal), b.distance).addScaledVector(cross, c.distance).multiplyScalar(1 / det)
      const active: number[] = []
      let feasible = true
      for (let n = 0; n < planes.length; n++) {
        const residual = planes[n].normal.dot(p) - planes[n].distance
        if (residual > tolerance) { feasible = false; break }
        if (residual >= -tolerance) active.push(n)
      }
      if (!feasible || active.length < 3) continue
      const key = JSON.stringify(active.map(index => planes[index].face.id))
      if ((candidates.get(key)?.determinant ?? 0) >= strength) continue
      candidates.set(key, { key, point: p.clone(), planes: active, determinant: strength })
    }
  }
  if (candidates.size < 4) throw new Error('Bevel width removes the rolling-ball core. Reduce Width.')
  return Array.from(candidates.values(), ({ key, point, planes: active }) => {
    const incident = active.map(index => planes[index].vertexIds)
    const common = Array.from(incident[0]).filter(id => incident.every(vertices => vertices.has(id)))
    if (common.length !== 1) throw new Error('Bevel width merges unrelated corners. Reduce Width.')
    return { key, point, planes: active, parent: common[0] }
  }).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}

/** Detach the local-metre vertex from its numerical working vector. */
function xyz(point: Vector3) { return { x: point.x, y: point.y, z: point.z } }
