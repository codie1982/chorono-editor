import { Vector3 } from 'three'
import type { ModelVector } from '../../content/types'
import type { MeshEdge, MeshSnapshot } from './meshSnapshot'

export interface ClosedEdgeLoop {
  readonly edgeIds: readonly string[]
  readonly vertexIds: readonly string[]
  readonly center: ModelVector
}

/** Area centroid of an ordered cross-section in mesh-local metres. The
 * area normal defines the projection plane through the vertex mean. Reject faces
 * with negligible area or a deviation over the specified fraction of the
 * section radius (5% by default). The result
 * is independent of winding and sampling density along a straight edge. */
export function edgeLoopCentroid(points: readonly ModelVector[], maxDeviation = .05): ModelVector | undefined {
  if (points.length < 3) return undefined
  const vertices = points.map(({ x, y, z }) => new Vector3(x, y, z))
  const origin = vertices.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(vertices.length)
  const offsets = vertices.map(p => p.sub(origin))
  const radius = Math.sqrt(Math.max(...offsets.map(p => p.lengthSq())))
  const area = new Vector3(), cross = new Vector3()
  offsets.forEach((p, i) => area.add(cross.crossVectors(p, offsets[(i + 1) % offsets.length])))
  const size = area.length()
  if (!Number.isFinite(size) || size <= Math.max(1e-18, radius * radius * 1e-8)) return undefined
  const normal = area.divideScalar(size)
  if (offsets.some(p => Math.abs(p.dot(normal)) > radius * maxDeviation)) return undefined
  const projected = offsets.map(p => p.addScaledVector(normal, -p.dot(normal)))
  const center = new Vector3()
  projected.forEach((p, i) => {
    const q = projected[(i + 1) % projected.length], weight = normal.dot(cross.crossVectors(p, q))
    center.addScaledVector(p, weight).addScaledVector(q, weight)
  })
  center.divideScalar(3 * size).add(origin)
  return { x: center.x, y: center.y, z: center.z }
}

const cache = new WeakMap<MeshSnapshot, Map<number, ReadonlyMap<string, ClosedEdgeLoop>>>()

/** Enumerate simple closed cross-sections from logical edges, with one entry
 * per edge regardless of traversal direction. Only a unique opposite edge at
 * a valence-four vertex, a perimeter at a regular cap, or a genuine border
 * continues the walk. Poles, nonmanifold edges, open and ambiguous walks stop.
 * Renderer triangles, projection and object transforms are intentionally absent. */
export function closedEdgeLoops(mesh: MeshSnapshot, maxDeviation = .05): ReadonlyMap<string, ClosedEdgeLoop> {
  const byDeviation = cache.get(mesh) ?? new Map<number, ReadonlyMap<string, ClosedEdgeLoop>>()
  const cached = byDeviation.get(maxDeviation)
  if (cached) return cached
  const result = new Map<string, ClosedEdgeLoop>()
  const byVertex = new Map(mesh.vertices.map(vertex => [vertex.id, { position: vertex.position, edges: new Array<MeshEdge>() }]))
  const halfFaces = new Map(mesh.halfEdges.map(half => [half.id, half.faceId]))
  const edgeFaces = new Map(mesh.edges.map(edge => [edge.id, edge.halfEdgeIds.map(id => halfFaces.get(id)!)]))
  const capIds = new Set(mesh.faces.filter(face => face.corners.length > 4).map(face => face.id))
  for (const edge of mesh.edges) for (const id of edge.vertices) byVertex.get(id)?.edges.push(edge)

  /** Resolve an unambiguous next edge from the local face fan. */
  const nextEdge = (edge: MeshEdge, vertex: string) => {
    const incident = byVertex.get(vertex)!.edges, others = incident.filter(e => e !== edge)
    if (incident.some(e => e.halfEdgeIds.length < 1 || e.halfEdgeIds.length > 2)) return undefined
    const faces = edgeFaces.get(edge.id)!
    const cap = faces.find(id => capIds.has(id))
    const candidates = edge.halfEdgeIds.length === 1 ? others.filter(e => e.halfEdgeIds.length === 1)
      : incident.length === 3 && cap ? others.filter(e => edgeFaces.get(e.id)!.includes(cap))
      : incident.length === 4 ? others.filter(e => !edgeFaces.get(e.id)!.some(id => faces.includes(id))) : []
    return candidates.length === 1 ? candidates[0] : undefined
  }

  for (const seed of mesh.edges) {
    if (result.has(seed.id)) continue
    const vertexIds = [seed.vertices[0]], edges = [seed], visited = new Set(vertexIds)
    let edge = seed, vertex = seed.vertices[1]
    while (!visited.has(vertex)) {
      vertexIds.push(vertex); visited.add(vertex)
      const next = nextEdge(edge, vertex)
      if (!next || next === seed || result.has(next.id)) break
      edges.push(next); edge = next
      vertex = edge.vertices[edge.vertices[0] === vertex ? 1 : 0]
    }
    if (vertex !== vertexIds[0] || vertexIds.length !== edges.length || nextEdge(edge, vertex) !== seed) continue
    const center = edgeLoopCentroid(vertexIds.map(id => byVertex.get(id)!.position), maxDeviation)
    if (center) {
      const loop: ClosedEdgeLoop = { center, vertexIds, edgeIds: edges.map(e => e.id) }
      for (const id of loop.edgeIds) result.set(id, loop)
    }
  }
  byDeviation.set(maxDeviation, result)
  cache.set(mesh, byDeviation)
  return result
}
