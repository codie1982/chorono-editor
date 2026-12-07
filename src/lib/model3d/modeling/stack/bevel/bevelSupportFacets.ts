import { Vector3 } from 'three'
import { convexPolyhedronFrame } from '../../poly/convexPolyhedronFrame'
import { meshConnectivity } from '../../poly/meshConnectivity'
import { meshPolygonFrame, meshFaceAreaVector, triangulateMesh } from '../../poly/meshTriangulation'
import type { MeshCorner, MeshSnapshot } from '../../poly/meshSnapshot'
import { generatedPolyIds } from '../generatedPolyIds'

const diagonals = [[[0, 1, 2], [0, 2, 3]], [[0, 1, 3], [1, 2, 3]]] as const

/** A nonplanar quad has two discrete triangulations. Use the one for which
 * both directed triangles support the closed source polyhedron. Preserve the
 * surface's perimeter, stable corner IDs and original UV/slot ownership.
 * Planar inputs use the legacy path and are never rebuilt here. */
export function bevelSupportFacets(source: MeshSnapshot, stageId: string) {
  const positions = new Map(source.vertices.map(({ id, position: p }) => [id, new Vector3(p.x, p.y, p.z)]))
  const warped = source.faces.filter(face => face.corners.length === 4 && meshPolygonFrame(face.corners.map(corner => positions.get(corner.vertexId)!)).nonplanar)
  if (!warped.length) return undefined
  if (source.edges.some(edge => edge.halfEdgeIds.length !== 2)) throw new Error('Bevel requires a closed convex manifold. Close open boundaries first.')
  if ((source.faces.length + warped.length * 4) * source.vertices.length > 2_000_000) throw new Error('Bevel exceeds the convexity validation budget.')
  triangulateMesh(source)
  const points = Array.from(positions.values()), first = points[0]
  const epsilon = Math.max(1e-9, ...points.map(p => p.distanceTo(first) * 1e-8))
  const replacements = new Map(warped.map(face => {
    const split = diagonals.find(triangles => triangles.every(indices => {
      const triangle = indices.map(i => positions.get(face.corners[i].vertexId)!)
      const origin = triangle[0], area = meshFaceAreaVector(triangle)
      const n = new Vector3(area.x, area.y, area.z)
      if (n.length() <= epsilon ** 2) return false
      n.normalize()
      return points.every(point => n.dot(point.clone().sub(origin)) <= epsilon)
    }))
    if (!split) throw new Error('Bevel requires an outward convex surface. Split or repair the warped face ' + face.id + '.')
    return [face.id, split] as const
  }))
  const faceIds = generatedPolyIds('poly-bevel-facets-v1', stageId, 'f', warped.map(face => face.id), source.faces.map(face => face.id))
  const role = (face: string, from: number, to: number) => [face, from, to].join(':')
  const cornerRoles = Array.from(replacements, ([face, tris]) => tris.flatMap(indices => indices.flatMap((i, j) => {
    const next = indices[(j + 1) % indices.length]
    return (i + 1) % 4 === next ? [] : [role(face, i, next)]
  }))).flat()
  const cornerIds = generatedPolyIds('poly-bevel-facets-v1', stageId, 'h', cornerRoles, source.halfEdges.map(half => half.id))
  const faceParents = new Map<string, string>(), cornerParents = new Map<string, string>()
  const faces = source.faces.flatMap(face => {
    const split = replacements.get(face.id)
    if (!split) return [face]
    return split.map((indices, i) => {
      const id = i === 0 ? face.id : faceIds.get(face.id)!
      if (i !== 0) faceParents.set(id, face.id)
      const corners = indices.map((j, k): MeshCorner => {
        const original = face.corners[j], next = indices[(k + 1) % indices.length]
        if ((j + 1) % 4 === next) return original
        const halfEdgeId = cornerIds.get(role(face.id, j, next))!
        cornerParents.set(halfEdgeId, original.halfEdgeId)
        return { ...original, halfEdgeId }
      })
      return { id, corners, outerHalfEdgeId: corners[0].halfEdgeId }
    })
  })
  const mesh = meshConnectivity(source.vertices, faces, source.edges)
  return { mesh, faceParents, cornerParents, ...convexPolyhedronFrame(mesh, 'Bevel') }
}
