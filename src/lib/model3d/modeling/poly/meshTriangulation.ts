import earcut from 'earcut'
import { orient2d } from 'robust-predicates'
import { closedSegmentsMeet, ringArea } from '../../../geometry/planar/contours'
import type { MeshCorner, MeshSnapshot } from './meshSnapshot'
import type { ModelVector } from '../../content/types'

export interface MeshRenderTriangle { readonly faceId: string; readonly corners: readonly [MeshCorner, MeshCorner, MeshCorner] }

/** Sum the oriented double-area vectors of a closed polygon relative to its
 * first corner. Equivalent to area-weighted triangle normals on planar faces;
 * translation-relative products avoid large-origin cancellation. Input is
 * borrowed in local metres; degenerate/nonplanar admission belongs to caller. */
export function meshFaceAreaVector(points: readonly ModelVector[]): ModelVector {
  const origin = points[0], result = { x: 0, y: 0, z: 0 }
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    result.x += (a.y - origin.y) * (b.z - origin.z) - (a.z - origin.z) * (b.y - origin.y)
    result.y += (a.z - origin.z) * (b.x - origin.x) - (a.x - origin.x) * (b.z - origin.z)
    result.z += (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x)
  }
  return result
}

/** Derive GPU triangles from logical convex primitive faces. Fan diagonals are
 * render-only and never inserted into MeshSnapshot.edges. This compatibility
 * entry point retains v4 triangle ordering. Editable sources use triangulateMesh. */
export function triangulateConvexMesh(mesh: MeshSnapshot): readonly MeshRenderTriangle[] {
  const triangles: MeshRenderTriangle[] = []
  for (const face of mesh.faces) for (let i = 1; i < face.corners.length - 1; i++) {
    triangles.push({ faceId: face.id, corners: [face.corners[0], face.corners[i], face.corners[i + 1]] })
  }
  return triangles
}

/** Measure a simple polygon in local metres. Planarity uses its area-normal
 * plane through the first corner and a diagonal-relative length tolerance.
 * Degenerate faces are reported separately by the triangulator. */
export function meshPolygonFrame(points: readonly ModelVector[]) {
  const origin = points[0], { x: nx, y: ny, z: nz } = meshFaceAreaVector(points)
  const diagonal = Math.hypot(...(['x', 'y', 'z'] as const).map(axis => Math.max(...points.map(p => p[axis])) - Math.min(...points.map(p => p[axis]))))
  const epsilon = Math.max(1e-9, diagonal * 1e-8), magnitude = Math.hypot(nx, ny, nz)
  const axis = Math.abs(nx) >= Math.abs(ny) && Math.abs(nx) >= Math.abs(nz) ? 0 : Math.abs(ny) >= Math.abs(nz) ? 1 : 2
  const [x, y, z] = [nx / magnitude, ny / magnitude, nz / magnitude]
  const nonplanar = magnitude > epsilon ** 2 && points.some(p =>
    Math.abs((p.x - origin.x) * x + (p.y - origin.y) * y + (p.z - origin.z) * z) > epsilon)
  return { origin, axis, epsilon, degenerate: magnitude <= epsilon ** 2, nonplanar }
}

/** Triangulate bounded, simple polygons in their dominant plane using
 * Newell's area vector and the existing earcut backend. Corner references and
 * input winding survive; generated diagonals remain render-only. Rejects holes,
 * self-contact and degenerate output. Nonplanar quads are admitted for refined
 * cages if their dominant projection is simple; the deterministic projected
 * diagonal defines two triangles, not a bilinear patch. Other n-gons remain
 * planar. planarOnly preserves strict planar edit-tool preconditions.
 * Length tolerance is
 * max(1e-9 m, diagonal * 1e-8), with area tolerance its square. Callers admit
 * finite positions, valid corner references and the Q1 face/workload budgets. */
export function triangulateMesh(mesh: MeshSnapshot, options: { readonly planarOnly?: boolean } = {}): readonly MeshRenderTriangle[] {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const result: MeshRenderTriangle[] = []
  for (const face of mesh.faces) {
    const points = face.corners.map(corner => positions.get(corner.vertexId)!)
    const { origin, axis, epsilon, degenerate, nonplanar } = meshPolygonFrame(points)
    if (degenerate) throw new Error(`DEGENERATE: face ${face.id} has negligible area.`)
    if (nonplanar && (options.planarOnly || points.length !== 4)) throw new Error(`UNSUPPORTED: nonplanar face ${face.id}.`)
    const ring = points.map(p => {
      const delta = [p.x - origin.x, p.y - origin.y, p.z - origin.z]
      return { x: delta[(axis + 1) % 3], y: delta[(axis + 2) % 3] }
    })
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length]
      if (Math.hypot(a.x - b.x, a.y - b.y) <= epsilon) throw new Error(`DEGENERATE: face ${face.id} has a zero-length edge.`)
      for (let j = i + 2; j < ring.length; j++) {
        if (i === 0 && j === ring.length - 1) continue
        if (closedSegmentsMeet(a, b, ring[j], ring[(j + 1) % ring.length])) throw new Error(`SELF_INTERSECTION: face ${face.id}.`)
      }
    }
    const orientation = Math.sign(ringArea(ring))
    const convex = ring.every((a, i) => {
      const b = ring[(i + 1) % ring.length], c = ring[(i + 2) % ring.length]
      return Math.sign(orient2d(a.x, a.y, b.x, b.y, c.x, c.y)) === -orientation
    })
    const indices = convex ? Array.from({ length: ring.length - 2 }, (_, i) => [0, i + 1, i + 2]).flat()
      : earcut(ring.flatMap(p => [p.x, p.y]))
    if (indices.length !== (ring.length - 2) * 3) throw new Error(`DEGENERATE: face ${face.id} could not be triangulated completely.`)
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2]
      const area = ringArea([ring[a], ring[b], ring[c]])
      if (Math.abs(area) <= epsilon ** 2) throw new Error(`DEGENERATE: face ${face.id} has a zero-area triangle.`)
      const corners: [MeshCorner, MeshCorner, MeshCorner] = [face.corners[a], face.corners[b], face.corners[c]]
      if (Math.sign(area) !== orientation) [corners[1], corners[2]] = [corners[2], corners[1]]
      result.push({ faceId: face.id, corners })
    }
  }
  return result
}
