import { Mesh2DAdjacencyBuilder } from '../Mesh2DAdjacencyBuilder'
import type { Mesh2DGeometry } from '../../../types/mesh2d'
import { MeshSelectionRoutes } from '../selection/MeshSelectionRoutes'
import { meshLogicalEdges, meshEdgeKey, type MeshEditFace, type MeshFaceTopology } from '../selection/MeshFaceTopology'
import { MeshModelingTopology } from '../modeling/MeshModelingTopology'
import type { MeshTopologyEdit } from './topologyEdit'
import type { EditBuffers } from './vertexTopology'

export const maxConnectSegments = 32

/** Fractions inside each cut edge. Pinch scales spacing about the midpoint
 * and Slide moves the entire set by a fraction of the remaining free margin.
 * Both are percentages. Endpoint collisions and reversed cuts fail explicitly. */
export function connectFractions({ segments = 1, pinch = 0, slide = 0 }: Pick<MeshTopologyEdit, 'segments' | 'pinch' | 'slide'>) {
  if (!Number.isInteger(segments) || segments < 1 || segments > maxConnectSegments)
    throw new Error('Segments must be an integer from 1 to ' + maxConnectSegments + '.')
  if (![pinch, slide].every(n => Number.isFinite(n) && Math.abs(n) <= 99))
    throw new Error('Pinch and Slide must be between -99% and 99%.')
  const spacing = (1 - pinch / 100) / (segments + 1)
  const margin = (1 - (segments - 1) * spacing) / 2
  if (margin <= 0) throw new Error('Reduce the spread. The outer cuts would leave the edge.')
  return Array.from({ length: segments }, (_, i) => margin * (1 + slide / 100) + i * spacing)
}

/** Select a single open quad strip. An explicit ring must be continuous.
 * For two picked endpoints the existing Ring route includes intervening edges.
 * Start at a canonical end so reversing pick order cannot reverse Slide. */
function resolveRing(model: { faces: readonly MeshEditFace[]; edges: ReturnType<typeof meshLogicalEdges> }, ids: readonly string[]) {
  if (ids.length < 2 || new Set(ids).size !== ids.length) throw new Error('Select two opposite edges or one continuous quad ring.')
  const selection = new Set(ids)
  const edges = model.edges.filter(edge => selection.has(edge.id))
  if (edges.length !== ids.length) throw new Error('Select current logical edges, not renderer diagonals.')
  if (edges.length === 2) {
    const [a, b] = edges
    if ([a.a, a.b].some(index => index === b.a || index === b.b)) throw new Error('Adjacent edges cannot connect. Select opposite edges.')
    const route = new MeshSelectionRoutes(model.edges,model.faces).edgeRange(a.id,b.id,'ring')
    if (route.status !== 'found') throw new Error('Select opposite edges of one unambiguous quad strip. Try Split Edge on triangles.')
    route.ids.forEach(id => selection.add(id))
  }
  const chosen = new Map(model.edges.filter(edge => selection.has(edge.id)).map(edge => [meshEdgeKey(edge.a, edge.b), edge]))
  const neighbors = new Map(Array.from(chosen.keys(), key => [key, new Map<string, MeshEditFace>()]))
  for (const face of model.faces) {
    const sides = face.vertices.map((a, i, v) => meshEdgeKey(a, v[(i + 1) % v.length])).filter(key => chosen.has(key))
    if (sides.length < 2) continue
    const [a, b] = sides.map(key => chosen.get(key)!)
    if (sides.length !== 2 || face.kind !== 'quad' || new Set([a.a, a.b, b.a, b.b]).size !== 4)
      throw new Error('Select only opposite edges on each quad.')
    neighbors.get(sides[0])!.set(sides[1], face)
    neighbors.get(sides[1])!.set(sides[0], face)
  }
  const ends = Array.from(neighbors.keys()).filter(key => neighbors.get(key)!.size === 1).sort()
  if (ends.length !== 2) throw new Error('Connect needs one continuous open quad strip.')
  const ring: { a: number; b: number }[] = [chosen.get(ends[0])!]
  const visited = new Set<string>()
  let key = ends[0]
  while (!visited.has(key)) {
    visited.add(key)
    const next = Array.from(neighbors.get(key)!).find(([id]) => !visited.has(id))
    if (!next) break
    const [id, face] = next, prev = ring.at(-1)!
    const v = face.vertices, i = v.indexOf(prev.a), step = v[(i + 1) % 4] === prev.b ? 1 : -1
    ring.push({ a: v[(i - step + 4) % 4], b: v[(i + 2) % 4] })
    key = id
  }
  if (ring.length !== chosen.size) throw new Error('Connect cannot cross disconnected edges or a UV seam.')
  return ring
}

/** Build one stable chain per logical edge. Coincident vertices with different
 * UVs represent a split island; do not cut one side of such a seam. Local XY
 * and UV share interpolation fractions. Terminal neighbors are retriangulated
 * inside their original triangles to avoid a T-junction or altered UV field. */
export function connectEdges(input: Mesh2DGeometry, topology: MeshFaceTopology, edit: MeshTopologyEdit, out: EditBuffers) {
  if (!edit.vertexId) throw new Error('Connect requires a fresh vertex ID seed.')
  const cuts = connectFractions(edit)
  const { faces } = topology
  const edges = meshLogicalEdges(new Mesh2DAdjacencyBuilder().build(input.topology), topology, input.topology.vertexIds)
  if (edit.kind !== 'connectEdges' && edit.ids.length !== 1) throw new Error('Select one current edge.')
  const ring = edit.kind === 'divideEdge' ? edges.filter(edge => edge.id === edit.ids[0])
    : resolveRing({ faces,edges }, edit.kind === 'loopCut' ? new MeshSelectionRoutes(edges,faces).quadRing(edit.ids[0]) : edit.ids)
  if (!ring.length) throw new Error('Select a current edge.')
  new MeshModelingTopology().assertBudget(out.ids.length + ring.length * cuts.length,
    input.topology.triangleIndices.length / 3 + 2 * ring.length * cuts.length)
  const cutVertices = new Set(ring.flatMap(({ a, b }) => [a, b]))
  const xyKey = (i: number) => out.positions[2 * i] + ':' + out.positions[2 * i + 1]
  const endpoints = new Map(Array.from(cutVertices, i => [xyKey(i), i]))
  out.ids.forEach((_, i) => {
    const j = endpoints.get(xyKey(i))
    if (j !== undefined && i !== j && Math.hypot(out.uvs[2*i]-out.uvs[2*j], out.uvs[2*i+1]-out.uvs[2*j+1]) > 1e-6)
      throw new Error('Connect cannot cut a split UV seam. Choose a continuous UV strip.')
  })
  const chains = new Map<string, number[]>(), known = new Set(out.ids)
  for (const { a, b } of ring) {
    const key = meshEdgeKey(a, b), chain = [a]
    cuts.forEach((t, index) => {
      const id = edit.vertexId + ':' + key + ':' + index
      if (known.has(id)) throw new Error('Connect vertex already exists.')
      chain.push(out.ids.length)
      out.ids.push(id)
      for (const buffer of [out.positions, out.uvs])
        for (let k = 0; k < 2; k++) buffer.push(buffer[2*a+k] * (1-t) + buffer[2*b+k] * t)
    })
    chains.set(key, [...chain, b])
  }
  const chainFor = (a: number, b: number) => {
    const chain = chains.get(meshEdgeKey(a, b))
    return chain && (chain[0] === a ? chain : [...chain].reverse())
  }
  for (const face of faces) {
    const v = face.vertices, index = v.findIndex((a, i) => chains.has(meshEdgeKey(a, v[(i + 1) % v.length])))
    if (index < 0) continue
    out.removed.add(face.id)
    const [a,b,c,d] = [...v.slice(index), ...v.slice(0,index)]
    const top = chainFor(a,b)!, bottom = d !== undefined && chainFor(d,c)
    if (bottom) {
      for (let i = 1; i < top.length; i++) out.added.push([top[i-1],top[i],bottom[i],bottom[i-1]])
    } else {
      const pivot = d !== undefined && index % 2 ? d : c
      for (let i = 1; i < top.length; i++) out.added.push([top[i-1],top[i],pivot])
      if (d !== undefined) out.added.push(index % 2 ? [b,c,d] : [a,c,d])
    }
  }
}
