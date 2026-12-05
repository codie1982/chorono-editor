import type { PolyStage } from '../stack/polyStackSource'
import { convexPolyhedronFrame } from './convexPolyhedronFrame'
import { clipConvexPolyStage } from './clipConvexPolyStage'
import { meshBoundaryLoops } from './meshBoundaryLoops'
import { appendSurfacePatch } from './meshSurfacePatch'
import type { MeshSnapshot } from './meshSnapshot'
import type { Vector3 } from 'three'

/** A single sharp interior edge or disjoint interior edges are eligible. The
 * geometry kernel separately checks planarity, convexity and width overlap. */
export function chamferSelectionMatches(mesh: MeshSnapshot, ids: readonly string[]): boolean {
  if (!ids.length) return false
  const wanted = new Set(ids), edges = mesh.edges.filter(edge => wanted.has(edge.id))
  const vertices = new Set(edges.flatMap(edge => edge.vertices))
  return edges.length === wanted.size && vertices.size === 2 * edges.length && edges.every(edge => edge.halfEdgeIds.length === 2)
}

/** E03 one planar segment per selected edge on a closed outward convex mesh.
 * Width is face setback in local metres. Cut in the bisector plane at the
 * projected setback distance, clip both affected sides, and cap the opening.
 * Multiple edges must be disjoint and their cuts independent. The first
 * unrelated corner reached by a cut is a strict no-overlap boundary. */
export function chamferEdges(input: PolyStage, ids: readonly string[], width: number, operation: string): PolyStage {
  if (!chamferSelectionMatches(input.mesh, ids)) throw new Error('Chamfer requires one sharp interior edge or disjoint interior edges.')
  if (width <= 1e-9) return input
  return [...ids].sort().reduce((stage, id) => chamferEdge(stage, id, width, operation), input)
}

/** Construct the exact one-edge support plane and close its oriented boundary. */
function chamferEdge(input: PolyStage, edgeId: string, width: number, operation: string): PolyStage {
  const mesh = input.mesh, edge = mesh.edges.find(edge => edge.id === edgeId)
  if (!edge || edge.halfEdgeIds.length !== 2) throw new Error('Chamfer edges overlap. Use a smaller width or fewer edges.')
  const { normals, positions, epsilon } = convexPolyhedronFrame(mesh, 'Chamfer')
  const [left, right] = [...edge.halfEdgeIds].sort().map(id => mesh.halfEdges.find(half => half.id === id)!)
  const a = normals.get(left.faceId)!, b = normals.get(right.faceId)!, dot = a.dot(b)
  if (Math.abs(dot) > 1 - 1e-10) throw new Error('Chamfer requires a sharp convex edge.')
  const n = a.clone().add(b).normalize(), origin = positions.get(left.from)!
  const setback = width * Math.sqrt((1 - dot) / 2)
  const distance = (p: typeof origin) => -setback - p.clone().sub(origin).dot(n)
  if (setback <= epsilon || mesh.vertices.some(vertex => !edge.vertices.includes(vertex.id) && distance(positions.get(vertex.id)!) <= epsilon))
    throw new Error('Chamfer width reaches a neighbouring corner. Reduce Width.')
  return clipAndCap(input, n, distance, epsilon, `${operation}:${edgeId}`, edgeId, left.faceId, 'Chamfer')
}

/** Replace sharp convex edges by circular-profile chord strips. Radius is in
 * local metres. Incident face normals subtend angle α. A circle tangent to both
 * faces has center −r(a+b)/(1+a·b). Chord planes use midpoint normals and
 * radius projection r cos(α/2s), preserving tangency endpoints as s changes.
 * Existing convexity, UV and junction checks apply. Disjoint edge cuts that
 * reach any unrelated source corner are rejected atomically. */
export function filletEdges(input: PolyStage, ids: readonly string[], radius: number, segments: number, operation: string): PolyStage {
  if (!chamferSelectionMatches(input.mesh, ids)) throw new Error('Fillet requires one sharp interior edge or disjoint interior edges.')
  if (radius <= 1e-9) return input
  return [...ids].sort().reduce((stage, id) => {
    const mesh = stage.mesh, edge = mesh.edges.find(candidate => candidate.id === id)
    if (!edge || edge.halfEdgeIds.length !== 2) throw new Error('Fillet edges overlap. Reduce Radius.')
    const { normals, positions, epsilon } = convexPolyhedronFrame(mesh, 'Fillet')
    const [left, right] = [...edge.halfEdgeIds].sort().map(halfId => mesh.halfEdges.find(half => half.id === halfId)!)
    const a = normals.get(left.faceId)!, b = normals.get(right.faceId)!, dot = a.dot(b)
    if (Math.abs(dot) > 1 - 1e-10) throw new Error('Fillet requires a sharp convex edge.')
    const angle = Math.acos(dot), step = angle / segments, origin = positions.get(left.from)!
    const tangent = b.clone().addScaledVector(a, -dot).normalize()
    const center = a.clone().add(b).multiplyScalar(-radius / (1 + dot))
    let next = stage
    for (let i = 0; i < segments; i++) {
      const theta = (i + .5) * step
      const normal = a.clone().multiplyScalar(Math.cos(theta)).addScaledVector(tangent, Math.sin(theta))
      const support = normal.dot(center) + radius * Math.cos(step / 2)
      const distance = (point: Vector3) => support - normal.dot(point.clone().sub(origin))
      if (-support <= epsilon || mesh.vertices.some(vertex => !edge.vertices.includes(vertex.id) && distance(positions.get(vertex.id)!) <= epsilon)) {
        throw new Error('Fillet radius reaches a neighbouring corner. Reduce Radius.')
      }
      next = clipAndCap(next, normal, distance, epsilon, `${operation}:${id}:${i}`, id, left.faceId, 'Fillet')
    }
    return next
  }, input)
}

/** Reuse the metric convex clipping and face/UV ownership for each profile plane. */
function clipAndCap(input: PolyStage, normal: Vector3, distance: (p: Vector3) => number,
  epsilon: number, stageId: string, edgeId: string, parent: string, label: 'Chamfer' | 'Fillet') {
  const cut = clipConvexPolyStage(input, { distance, epsilon, stageId,
    snap: p => p.addScaledVector(normal, distance(p)), namespace: 'poly-chamfer-clip-v1',
    uvNamespace: 'poly-chamfer-clip-uv-v1', label })
  const loops = meshBoundaryLoops(cut.mesh)
  if (loops.length !== 1) throw new Error(`${label} produced an ambiguous junction.`)
  return appendSurfacePatch(cut, [], [{ role: edgeId, vertices: loops[0].map(half => half.from).reverse(),
    parent }], stageId, label, { planar: true })
}
