import type { Mesh2DGeometry } from '../../../types/mesh2d'
import { Mesh2DBoundaryRingExtractor } from '../Mesh2DBoundaryRingExtractor'
import { MeshUVSampler } from '../modeling/subdivision/MeshUVSampler'
import { meshEdgeKey } from '../selection/MeshFaceTopology'
import type { MeshTopologyEdit } from './topologyEdit'
import type { EditBuffers } from './vertexTopology'

/** Resolve only complete, unambiguous boundaries. Returned loops are directed
 * with the current material on their positive side, including inside holes. */
export function selectedMeshBorders(input: Mesh2DGeometry, ids: readonly string[], count: number) {
  const rings = new Mesh2DBoundaryRingExtractor().extract(input)
  const selection = new Set(ids), names = input.topology.vertexIds
  const chosen = rings.filter(ring => ring.vertexIndices.every((a,i,v) => {
    const b = v[(i+1)%v.length]
    return selection.has(JSON.stringify([names[Math.min(a,b)], names[Math.max(a,b)]]))
  }))
  if (chosen.length !== count || chosen.reduce((n,r) => n+r.vertexIndices.length,0) !== ids.length)
    throw new Error(count === 1 ? 'Select one complete border.' : 'Select a hole and its inner island.')
  return { chosen, rings }
}

/** Fill only the space between a hole and its single nested island. Equal
 * edge counts allow a deterministic cyclic alignment at the closest corner.
 * Shared triangle validation rejects twisted or collapsed bridge cells. */
export function bridgeBorders(input: Mesh2DGeometry, edit: MeshTopologyEdit, out: EditBuffers) {
  const { chosen,rings } = selectedMeshBorders(input, edit.ids, 2)
  const hole = chosen.find(r => r.role === 'hole'), inner = chosen.find(r => r.role === 'outer')
  if (!hole || !inner || inner.parentIndex !== rings.indexOf(hole) ||
    rings.filter(r => r.parentIndex === inner.parentIndex).length !== 1 ||
    hole.vertexIndices.length !== inner.vertexIndices.length)
    throw new Error('Bridge needs one hole and its only island with matching vertex counts.')
  const first = hole.points[0], dist = inner.points.map(p => Math.hypot(p.x-first.x,p.y-first.y))
  const start = dist.reduce((best,d,i) => d < dist[best] ? i : best,0)
  const n = inner.vertexIndices.length, at = (i:number) => inner.vertexIndices[(start+n-i)%n]
  hole.vertexIndices.forEach((a,i,v) => out.added.push([v[(i+1)%n],a,at(i),at(i+1)]))
}

/** Build a planar parallel strip. For an inset the miter points into the
 * selected convex face. For extrusion it points out of a boundary edge/loop.
 * Each corner's two incident unit normals n,m give (n+m)*d/(1+dot(n,m)).
 * Extrapolate the owning edge triangle's affine UV field on new exterior
 * vertices. Interior cuts sample the actual original piecewise UV surface. */
export function offsetStrip(input: Mesh2DGeometry, v: readonly number[], edit: MeshTopologyEdit, out: EditBuffers) {
  const d = edit.distance
  if (!edit.vertexId || d === undefined || !Number.isFinite(d) || d <= 0 || d > 1e6)
    throw new Error('Enter a positive offset in local pixels and a new vertex ID.')
  const p = input.positions, n = v.length, inset = edit.kind === 'insetFace'
  const sampler = new MeshUVSampler(input), triangles = input.topology.triangleIndices
  const owner = new Map<string,number>()
  for (let i = 0; i < triangles.length; i+=3) {
    for (let j = 0; j<3; j++) owner.set(meshEdgeKey(triangles[i+j],triangles[i+(j+1)%3]),i)
  }
  const normals = v.map((a,i) => {
    const b = v[(i+1)%n], dx = p[2*b]-p[2*a], dy = p[2*b+1]-p[2*a+1]
    const length = Math.hypot(dx,dy)
    return { x:dy/length, y:-dx/length }
  })
  const known = new Set(out.ids)
  const offset = v.map((a,i) => {
    const u = normals[n === 2 ? 0 : (i+n-1)%n], w = normals[n === 2 ? 0 : i]
    const denominator = 1+u.x*w.x+u.y*w.y
    if (denominator < 1e-8 || (inset && u.x*w.y-u.y*w.x <= 0))
      throw new Error('Select a convex face or a border without a reversing corner.')
    const amount = (inset ? -d : d)/denominator
    const x = p[2*a]+amount*(u.x+w.x), y = p[2*a+1]+amount*(u.y+w.y)
    const tri = owner.get(meshEdgeKey(a,v[(i+1)%n]))!
    const uv = inset ? sampler.sample(x,y) : sampler.sampleOnTriangle(tri,x,y,Infinity)
    if (!uv) throw new Error('Inset leaves this face. Reduce the distance.')
    const id = edit.vertexId + ':' + a
    if (known.has(id)) throw new Error('Offset vertex ID already exists.')
    out.positions.push(x,y)
    out.uvs.push(...uv)
    return out.ids.push(id)-1
  })
  for (let i=0; i<(n===2 ? 1 : n); i++) {
    const j = (i+1)%n
    out.added.push(inset ? [v[i],v[j],offset[j],offset[i]] : [v[j],v[i],offset[i],offset[j]])
  }
  if (inset) out.added.push(offset)
}
