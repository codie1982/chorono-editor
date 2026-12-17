import type { Mesh2DGeometry } from '../../../types/mesh2d'
import type { MeshEditFace } from '../selection/MeshFaceTopology'
import type { EditBuffers } from './vertexTopology'
import type { MeshTopologyEdit } from './topologyEdit'
import { MeshUVSampler } from '../modeling/subdivision/MeshUVSampler'

/** Insert an interior point in local pixels. Sample its UV from the original
 * rendered triangle. Requiring every child to have positive signed double
 * area (>1e-8 px², as in the shared validator) excludes exterior picks, edges
 * and points outside the kernel of a concave quad. Use Split Edge on edges. */
export function insertFaceVertex(input: Mesh2DGeometry, faces: readonly MeshEditFace[], edit: MeshTopologyEdit, out: EditBuffers) {
  const { x, y, vertexId } = edit
  const face = faces.find(face => face.id === edit.ids[0])
  if (edit.ids.length !== 1 || !face || !vertexId || out.ids.includes(vertexId) ||
    x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y))
    throw new Error('Add Vertex needs one current face, a new ID and a local position.')
  const index = out.ids.length, p = input.positions
  face.vertices.forEach((a, i, v) => {
    const b = v[(i+1) % v.length]
    const area = (p[2*b]-p[2*a]) * (y-p[2*a+1]) - (p[2*b+1]-p[2*a+1]) * (x-p[2*a])
    if (area <= 1e-8) throw new Error('Pick inside a face, or use Split Edge on its boundary.')
    out.added.push([a,b,index])
  })
  const uv = new MeshUVSampler(input).sample(x,y)
  if (!uv) throw new Error('Cannot sample the selected surface UV.')
  out.removed.add(face.id)
  out.ids.push(vertexId)
  out.positions.push(x,y)
  out.uvs.push(...uv)
}

/** Connect opposite corners within one logical quad. Delete removes the
 * entire incident star without filling holes. Break duplicates the corners
 * shared by one selected face and its neighbors; separate IDs preserve local
 * positions and UVs. A partial crack at an interior vertex would leave an
 * open fan, so the user must pick exactly the face's vertices. */
export function editVertexConnections(input: Mesh2DGeometry, faces: readonly MeshEditFace[], edit: MeshTopologyEdit, out: EditBuffers) {
  const wanted = new Set(edit.ids), selected = new Set<number>()
  input.topology.vertexIds.forEach((id, index) => { if (wanted.has(id)) selected.add(index) })
  if (selected.size !== edit.ids.length) throw new Error('Select distinct current mesh vertices.')
  const touched = faces.filter(face => face.vertices.some(v => selected.has(v)))
  if (edit.kind === 'deleteVertex') {
    if (touched.length === faces.length) throw new Error('Delete Vertex would remove all faces. Delete the layer instead.')
    touched.forEach(face => out.removed.add(face.id))
    return
  }
  if (edit.kind === 'connectVertices') {
    const shared = touched.filter(face => face.vertices.filter(v => selected.has(v)).length === 2)
    if (selected.size !== 2 || shared.length !== 1 || shared[0].kind !== 'quad')
      throw new Error('Choose two opposite vertices of the same quad.')
    const v = shared[0].vertices, i = v.findIndex(index => selected.has(index))
    if (!selected.has(v[i+2])) throw new Error('These vertices already share an edge.')
    const [a,b,c,d] = [...v.slice(i),...v.slice(0,i)]
    out.removed.add(shared[0].id)
    out.added.push([a,b,c],[a,c,d])
    return
  }
  const face = touched.find(face => face.vertices.length === selected.size && face.vertices.every(index => selected.has(index)))
  if (!face || !edit.vertexId) throw new Error('Break needs all vertices of one face to detach it without an open fan.')
  const shared = new Set(touched.filter(item => item !== face).flatMap(item => item.vertices))
  if (!face.vertices.some(v => shared.has(v))) throw new Error('This face is already detached.')
  out.removed.add(face.id)
  out.added.push(face.vertices.map(index => {
    if (!shared.has(index)) return index
    const id = edit.vertexId + ':' + index
    if (out.ids.includes(id)) throw new Error('Break needs a fresh vertex ID.')
    const duplicate = out.ids.length
    out.ids.push(id)
    out.positions.push(...input.positions.slice(2*index,2*index+2))
    out.uvs.push(...input.uvs.slice(2*index,2*index+2))
    return duplicate
  }))
}
