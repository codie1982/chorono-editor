import type { Mesh2DGeometry } from '../../../types/mesh2d'
import type { MeshEditFace } from '../selection/MeshFaceTopology'
import { bridgeBorders, offsetStrip, selectedMeshBorders } from './borderConstruction'
import type { MeshTopologyEdit } from './topologyEdit'
import type { EditBuffers } from './vertexTopology'
import { editVertexConnections, insertFaceVertex } from './vertexConnections'

/** A logical edge follows the positive winding of its incident face. */
function owners(faces: readonly MeshEditFace[], ids: readonly string[], name: string) {
  const result: { face: MeshEditFace; loop: number[] }[] = []
  for (const face of faces) {
    const v = face.vertices
    const i = v.findIndex((a,i) => {
      const b = v[(i+1)%v.length]
      return JSON.stringify([ids[Math.min(a,b)],ids[Math.max(a,b)]]) === name
    })
    if (i >= 0) result.push({face, loop:[...v.slice(i),...v.slice(0,i)]})
  }
  if (!result.length || result.length > 2) throw new Error('Select a current logical mesh edge.')
  return result
}

/** Slide follows the two rails of the selected side of a quad. Chamfer splits
 * the edge into two rails at a local-pixel distance. Restrict the latter to
 * strip endpoints where no unattached partial fan could remain. */
function moveEdge(input: Mesh2DGeometry, faces: readonly MeshEditFace[], sides: ReturnType<typeof owners>, edit: MeshTopologyEdit, out: EditBuffers) {
  if (sides.length !== 2 || sides.some(s => s.loop.length !== 4)) throw new Error('Choose an interior edge joining two quads.')
  const slide = edit.slide ?? 0, distance = edit.distance ?? 0
  const chamfer = edit.kind === 'chamferEdge'
  if (chamfer) {
    const [a,b] = sides[0].loop
    if (!edit.vertexId || !Number.isFinite(distance) || distance <= 0 || distance > 1e6 ||
      faces.filter(f => f.vertices.includes(a) || f.vertices.includes(b)).length !== 2)
      throw new Error('Chamfer needs a positive distance and two quads with boundary endpoints.')
  } else if (!Number.isFinite(slide) || Math.abs(slide) > 99 || slide === 0)
    throw new Error('Set a nonzero Slide between −99% and 99%.')
  for (let i=0; i<sides.length; i++) {
    const {face,loop:[a,b,c,d]} = sides[i]
    if (!chamfer && i !== (slide < 0 ? 1 : 0)) continue
    const indices = [[a,d],[b,c]].map(([from,to]) => {
      const p = input.positions, length = Math.hypot(p[2*to]-p[2*from],p[2*to+1]-p[2*from+1])
      const t = chamfer ? distance/length : Math.abs(slide)/100
      if (t >= 1) throw new Error('Reduce Chamfer distance to fit the adjoining edges.')
      let index = from
      if (chamfer && i === 1) {
        const id = edit.vertexId+':'+from
        if (out.ids.includes(id)) throw new Error('Chamfer vertex already exists.')
        index = out.ids.push(id)-1
      }
      for (const key of ['positions','uvs'] as const) for (let k=0;k<2;k++)
        out[key][index*2+k] = input[key][from*2+k]*(1-t)+input[key][to*2+k]*t
      return index
    })
    if (chamfer && i === 1) {
      out.removed.add(face.id)
      out.added.push([...indices,c,d],[a,b,indices[1],indices[0]])
    }
  }
}

/** Bridge facing borders, dissolve an interior triangle diagonal or expose
 * rails to Slide and Chamfer. Mesh admission additionally checks orientation. */
export function constructEdge(input: Mesh2DGeometry, faces: readonly MeshEditFace[], edit: MeshTopologyEdit, out: EditBuffers) {
  const count = edit.kind === 'bridgeEdges' ? 2 : 1
  if (edit.ids.length !== count || new Set(edit.ids).size !== count)
    throw new Error(count === 2 ? 'Select two facing border edges.' : 'Select one edge.')
  const sides = owners(faces,out.ids,edit.ids[0])
  const [a,b,c] = sides[0].loop
  if (edit.kind === 'bridgeEdges') {
    const target = owners(faces,out.ids,edit.ids[1])
    const [u,v] = target[0].loop
    if (target.length !== 1 || sides.length !== 1 || new Set([a,b,u,v]).size !== 4)
      throw new Error('Bridge needs two disjoint boundary edges.')
    out.added.push([b,a,v,u])
  } else if (edit.kind === 'extrudeEdge') {
    if (sides.length !== 1) throw new Error('Extrude needs a boundary edge.')
    offsetStrip(input,[a,b],edit,out)
  } else if (edit.kind === 'removeEdge') {
    if (sides.length !== 2 || sides.some(side => side.loop.length !== 3)) throw new Error('Remove needs the common diagonal of two triangles.')
    const d = sides[1].loop[2]
    sides.forEach(side => out.removed.add(side.face.id))
    out.added.push([a,d,b,c])
  } else if (edit.kind === 'slideEdge' || edit.kind === 'chamferEdge') moveEdge(input,faces,sides,edit,out)
  else throw new Error('Unknown mesh edge operation.')
}

/** One face owns its mapping via seam copies of shared vertices. The mapping
 * is normalized to the local axis-aligned bounds. Flip changes a quad's
 * diagonal because reversed face winding is illegal in the planar data model. */
export function constructFace(input: Mesh2DGeometry, faces: readonly MeshEditFace[], edit: MeshTopologyEdit, out: EditBuffers) {
  const face = faces.find(f => f.id === edit.ids[0])
  if (!face || edit.ids.length !== 1) throw new Error('Choose one current face.')
  const v = face.vertices, [a,b,c,d] = v, p = input.positions
  const shared = faces.some(f => f !== face && f.vertices.some(j => v.includes(j)))
  if (edit.kind === 'insetFace' || edit.kind === 'extrudeFace') {
    if (edit.kind === 'insetFace') out.removed.add(face.id)
    else if (shared) throw new Error('Extrude needs an isolated face. Use Inset or extrude a boundary edge.')
    offsetStrip(input,v,edit,out)
  } else if (edit.kind === 'subdivideFace') {
    const mean = (k:number) => v.reduce((sum,index) => sum+p[2*index+k],0)/v.length
    insertFaceVertex(input,faces,{...edit,x:mean(0),y:mean(1)},out)
  } else if (edit.kind === 'triangulateFace' || edit.kind === 'flipFace') {
    if (face.kind !== 'quad') throw new Error('Choose a quad.')
    out.removed.add(face.id)
    if (edit.kind === 'triangulateFace') out.added.push([a,b,c],[a,c,d])
    else out.added.push([b,c,d,a])
  } else if (edit.kind === 'detachFace' || edit.kind === 'mapFaceUV') {
    if (shared || edit.kind === 'detachFace')
      editVertexConnections(input,faces,{...edit,kind:'breakVertices',ids:v.map(i => out.ids[i])},out)
    if (edit.kind === 'detachFace') return
    const indices = shared ? out.added[0] : v
    for (let k=0; k<2; k++) {
      const values = v.map(i => p[2*i+k]), start = Math.min(...values), size = Math.max(...values)-start
      indices.forEach((index,i) => { out.uvs[2*index+k] = (values[i]-start)/size })
    }
  } else throw new Error('Unknown mesh face operation.')
}

/** Complete loops only. Fill uses the existing constrained triangulation path. */
export function constructBorder(input: Mesh2DGeometry, edit: MeshTopologyEdit, out: EditBuffers) {
  if (edit.kind === 'bridgeBorders') bridgeBorders(input,edit,out)
  else if (edit.kind === 'extrudeBorder') offsetStrip(input,selectedMeshBorders(input,edit.ids,1).chosen[0].vertexIndices,edit,out)
  else throw new Error('Unknown border operation.')
}
