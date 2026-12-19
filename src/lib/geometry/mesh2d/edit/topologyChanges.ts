import type { Mesh2DGeometry } from '../../../types/mesh2d'
import { MeshFaceTopology } from '../selection/MeshFaceTopology'
import type { MeshTopologyEdit } from './topologyEdit'
import { usesCutSettings } from './componentTools'
import { meshVertexWelds } from './vertexWeld'

/** Snapshot stable logical IDs in the same orientation used by viewport picks.
 * The index order survives compaction because retained vertices stay ordered. */
function components(geometry: Mesh2DGeometry, legacyGrid?: MeshTopologyEdit['legacyGrid']) {
  const ids = geometry.topology.vertexIds
  const faces = new Map<string, readonly string[]>()
  const edges = new Map<string, readonly string[]>()
  for (const face of new MeshFaceTopology(geometry, legacyGrid).faces) {
    faces.set(
      face.id,
      face.vertices.map((index) => ids[index]),
    )
    face.vertices.forEach((a, i, loop) => {
      const b = loop[(i + 1) % loop.length]
      const pair = [ids[Math.min(a, b)], ids[Math.max(a, b)]]
      edges.set(JSON.stringify(pair), pair)
    })
  }
  return { vertices: new Set(ids), edges, faces }
}

/** Stable ID changes for an applied operation. An unchanged ID maps to itself
 * implicitly. A removed component maps to its replacement IDs or an empty
 * array. Fill only adds faces and any internal edges. No scene data is mutated. */
export function meshTopologyChanges(before: Mesh2DGeometry, after: Mesh2DGeometry, edit: MeshTopologyEdit) {
  if (edit.kind === 'collapseEdge') edit = { ...edit,kind:'collapseVertices',ids:JSON.parse(edit.ids[0]) }
  const from = components(before, edit.legacyGrid),
    to = components(after)
  const removedFaces = Array.from(from.faces.keys()).filter((id) => !to.faces.has(id))
  const addedFaces = Array.from(to.faces.keys()).filter((id) => !from.faces.has(id))
  const removedEdges = Array.from(from.edges.keys()).filter((id) => !to.edges.has(id))
  const addedEdges = Array.from(to.edges.keys()).filter((id) => !from.edges.has(id))
  const removedVertices = Array.from(from.vertices).filter((id) => !to.vertices.has(id))
  const addedVertices = Array.from(to.vertices).filter((id) => !from.vertices.has(id))
  const vertexIds = before.topology.vertexIds
  const weld = edit.kind === 'collapseVertices' || edit.kind === 'weldVertices' || edit.kind === 'targetWeld'
  const welded = new Map(weld ? meshVertexWelds(before, edit).flatMap(({ keep, members }) =>
    members.map(index => [vertexIds[index], vertexIds[keep]] as const)) : [])
  const corners = new Map(addedVertices.filter(id => edit.kind === 'chamferVertex' && id.startsWith(edit.vertexId + ':'))
    .map(id => [id, vertexIds[Number(id.slice(id.lastIndexOf(':') + 1))]] as const))
  const removedCorner = edit.kind === 'chamferVertex' ? edit.ids[0] : undefined
  // Connect IDs carry source endpoint indices and cut ordinal. Rebuild
  // ancestry from the immutable, hash-checked input, without XY guessing.
  const sources = new Map<string, readonly string[]>()
  for (const id of addedVertices) {
    if (usesCutSettings(edit.kind)) {
      const [a,b] = id.split(':').slice(-3).map(Number)
      sources.set(id,[vertexIds[a],vertexIds[b]])
    } else if (['breakVertices','mapFaceUV','detachFace','insetFace','chamferEdge'].includes(edit.kind)) sources.set(id,[vertexIds[Number(id.split(':').at(-1))]])
    else if (['addVertex','subdivideFace'].includes(edit.kind)) sources.set(id,from.faces.get(edit.ids[0])!)
  }
  const joinedEdges: string[] = []
  const connect = usesCutSettings(edit.kind) || edit.kind === 'connectVertices'
  const split = connect || ['breakVertices','mapFaceUV','detachFace','insetFace','chamferEdge','addVertex','subdivideFace','triangulateFace','flipFace'].includes(edit.kind)
  const faces = new Map<string, string[]>(),
    edges = new Map<string, string[]>()
  const matchKey = (ids: readonly string[]) => JSON.stringify(Array.from(new Set(ids)).sort())
  const weldedFaces = weld ? new Map(Array.from(to.faces, ([id, ids]) => [matchKey(ids), id])) : null
  const weldedEdges = weld ? new Map(Array.from(to.edges, ([id, ids]) => [matchKey(ids), id])) : null
  const remapped = (components: ReadonlyMap<string, string>, ids: readonly string[]) => {
    const target = components.get(matchKey(ids.map(id => welded.get(id) ?? id)))
    return target === undefined ? [] : [target]
  }
  if (split) {
    const owned = new Map<string, string[]>()
    for (const id of removedFaces) {
      faces.set(id, [])
      for (const vertex of from.faces.get(id)!) {
        const list = owned.get(vertex) ?? []
        list.push(id)
        owned.set(vertex, list)
      }
    }
    for (const id of addedFaces) {
      const origins = to.faces.get(id)!.flatMap(vertex => sources.get(vertex) ?? [vertex])
      for (const owner of owned.get(origins[0]) ?? []) {
        if (origins.every(v => from.faces.get(owner)!.includes(v))) faces.get(owner)!.push(id)
      }
    }
    const indices = new Map(vertexIds.map((vertex, i) => [vertex,i]))
    removedEdges.forEach(id => edges.set(id, []))
    for (const id of addedEdges) {
      const [a,b] = to.edges.get(id)!
      const origins = Array.from(new Set([...(sources.get(a) ?? [a]), ...(sources.get(b) ?? [b])]))
      if (origins.length === 2) edges.get(JSON.stringify(origins.sort((a,b) => indices.get(a)! - indices.get(b)!)))?.push(id)
      if (edit.kind === 'connectVertices' || (connect && sources.has(a) && sources.has(b) && origins.length === 4))
        joinedEdges.push(id)
    }
  }
  for (const id of split ? [] : removedFaces) {
    const parent = from.faces.get(id)!
    faces.set(
      id,
      weldedFaces ? remapped(weldedFaces, parent)
        : edit.kind === 'flipEdge' || edit.kind === 'removeEdge' ? addedFaces
          : edit.kind === 'splitEdge'
            ? addedFaces.filter(child => to.faces.get(child)!.every(v => v === edit.vertexId || parent.includes(v)))
            : removedCorner && parent.includes(removedCorner)
              ? addedFaces.filter(child => to.faces.get(child)!.every(v => parent.includes(corners.get(v) ?? v)))
              : [],
    )
  }
  for (const id of split ? [] : removedEdges) {
    const endpoints = from.edges.get(id)!
    edges.set(
      id,
      weldedEdges ? remapped(weldedEdges, endpoints)
        : edit.kind === 'flipEdge' ? addedEdges
          : edit.kind === 'splitEdge'
            ? addedEdges.filter(edge => to.edges.get(edge)!.every(v => v === edit.vertexId || endpoints.includes(v)))
            : removedCorner && endpoints.includes(removedCorner)
              ? addedEdges.filter(edge => to.edges.get(edge)!.every(v => endpoints.includes(corners.get(v) ?? v)))
              : [],
    )
  }
  const vertices = new Map(removedVertices.map(id => {
    const kept = welded.get(id)
    return [id, id === removedCorner ? Array.from(corners.keys()) : kept && to.vertices.has(kept) ? [kept] : []]
  }))
  return {
    joinedEdges,
    addedFaces,
    removedFaces,
    addedEdges,
    removedEdges,
    addedVertices,
    removedVertices,
    replacements: { vertices, edges, faces },
  }
}
