import type { ModelVector } from '../../../content/types'
import type { MeshEdge, MeshSnapshot } from '../../poly/meshSnapshot'

export type SubdivisionBoundary = 'edgeOnly' | 'edgeAndCorner'

/** Object-local Catmull–Clark stencils, evaluated only from the old mesh.
 * Boundary edges are infinitely sharp; edgeAndCorner also pins one-face
 * boundary vertices. Uniform semi-sharp creases decay by one each level;
 * sharpness 10 stays infinite. Fractional rule transitions average only
 * disappearing sharpnesses, as in OpenSubdiv Sdc's uniform method.
 * This is finite cage refinement, not exact limit-surface evaluation.
 * https://opensubdiv.org/docs/subdivision_surfaces.html */
export function catmullClarkPoints(mesh: MeshSnapshot, boundary: SubdivisionBoundary, creases: ReadonlyMap<string, number>) {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const faces = new Map(mesh.faces.map(face => [face.id, mean(face.corners.map(corner => positions.get(corner.vertexId)!))]))
  const halves = new Map(mesh.halfEdges.map(half => [half.id, half]))
  const incidentEdges = new Map(mesh.vertices.map(vertex => [vertex.id, [] as MeshEdge[]]))
  const incidentFaces = new Map(mesh.vertices.map(vertex => [vertex.id, [] as string[]]))
  const sharpness = (edge: MeshEdge) => edge.halfEdgeIds.length === 1 ? 10 : creases.get(edge.id) ?? 0
  const midpoints = new Map<string, ModelVector>(), edges = new Map<string, ModelVector>()
  for (const edge of [...mesh.edges].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const points = edge.vertices.map(id => positions.get(id)!), midpoint = mean(points)
    midpoints.set(edge.id, midpoint)
    const smooth = mean([...points, ...edge.halfEdgeIds.map(id => faces.get(halves.get(id)!.faceId)!)])
    edges.set(edge.id, blend(smooth, midpoint, Math.min(1, sharpness(edge))))
    for (const id of edge.vertices) incidentEdges.get(id)!.push(edge)
  }
  for (const face of [...mesh.faces].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    for (const corner of face.corners) incidentFaces.get(corner.vertexId)!.push(face.id)
  const vertices = new Map<string, ModelVector>()
  for (const vertex of mesh.vertices) {
    const around = incidentEdges.get(vertex.id)!, neighbors = incidentFaces.get(vertex.id)!, n = around.length
    const smooth = mean([mean(neighbors.map(id => faces.get(id)!)), mean(around.map(edge => midpoints.get(edge.id)!)), vertex.position], [1 / n, 2 / n, (n - 3) / n])
    const rule = (children: boolean) => {
      const sharp = around.filter(edge => (children ? decayCrease(sharpness(edge)) : sharpness(edge)) > 0)
      if (boundary === 'edgeAndCorner' && neighbors.length === 1 || sharp.length > 2) return { kind: 'corner', point: vertex.position }
      if (sharp.length < 2) return { kind: 'smooth', point: smooth }
      return { kind: 'crease', point: mean([vertex.position, ...sharp.map(edge => positions.get(edge.vertices.find(id => id !== vertex.id)!)!)], [.75, .125, .125]) }
    }
    const parent = rule(false), child = rule(true)
    const fading = around.map(sharpness).filter(value => value > 0 && value <= 1)
    const weight = parent.kind === child.kind ? 1 : fading.reduce((sum, value) => sum + value, 0) / fading.length
    vertices.set(vertex.id, blend(child.point, parent.point, weight))
  }
  return { vertices, edges, faces }
}

/** Uniform finite crease decay; 10 denotes an infinite crease. */
export function decayCrease(value: number): number { return value >= 10 ? 10 : Math.max(0, value - 1) }

/** Weighted vector sum; omitted weights mean an arithmetic mean. No mutation. */
function mean(points: readonly ModelVector[], weights = points.map(() => 1 / points.length)): ModelVector {
  return points.reduce((out, point, i) => ({ x: out.x + point.x * weights[i], y: out.y + point.y * weights[i], z: out.z + point.z * weights[i] }), { x: 0, y: 0, z: 0 })
}

/** Affine interpolation of two local-metre points at a bounded weight. */
function blend(a: ModelVector, b: ModelVector, weight: number): ModelVector { return mean([a, b], [1 - weight, weight]) }
