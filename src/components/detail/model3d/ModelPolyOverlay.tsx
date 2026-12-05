'use client'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import type { PolyEditSelection, PolyProjection } from '@/lib/model3d/modeling/poly/editSelection'
import type { PolyEdgePath } from '@/lib/model3d/modeling/poly/edgeSelection'

/** Pointer-transparent logical mesh overlay. Render triangulation diagonals
 * are not shown as editable edges; only the current selection is emphasized. */
export function ModelPolyOverlay({ mesh, projection, selection, width, height, candidateEdges, edgePath, softWeights }: {
  mesh: MeshSnapshot; projection: PolyProjection | null; selection: PolyEditSelection; width: number; height: number; candidateEdges?: ReadonlySet<string>
  edgePath?: PolyEdgePath; softWeights?: ReadonlyMap<string, number>
}) {
  // The render effect refreshes projection after a topology-changing preview.
  if (!projection || selection.mode === 'object' || mesh.vertices.some(vertex => !projection.vertices[vertex.id])) return null
  const visible = new Set(projection.visibleFaces), selected = new Set(selection.ids)
  const visibleVertices = new Set(projection.visibleVertices ?? mesh.faces.filter(face => visible.has(face.id)).flatMap(face => face.corners.map(corner => corner.vertexId)))
  const facesByHalf = new Map(mesh.halfEdges.map(half => [half.id, half.faceId]))
  const visibleEdges = new Set(mesh.edges.filter(edge => edge.halfEdgeIds.some(id => {
    const faceId = facesByHalf.get(id)
    return !!faceId && visible.has(faceId)
  })).map(edge => edge.id))
  const faceSelected = selection.mode === 'polygon' || selection.mode === 'element'
  const edgeSelected = selection.mode === 'edge' || selection.mode === 'border'
  const pathEdges = new Set(edgePath?.ids)
  return <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3] h-full w-full" viewBox={`0 0 ${width} ${height}`}>
    {!candidateEdges && mesh.faces.filter(face => visible.has(face.id)).map(face => <polygon key={face.id}
      points={face.corners.map(corner => { const p = projection.vertices[corner.vertexId]; return `${p.x},${p.y}` }).join(' ')}
      fill={faceSelected && selected.has(face.id) ? '#fb923c55' : 'none'} stroke="#67e8f955" strokeWidth="1" />)}
    {(edgeSelected ? mesh.edges.filter(edge => visibleEdges.has(edge.id) && (!candidateEdges || candidateEdges.has(edge.id))) : []).map(edge => {
      const a = projection.vertices[edge.vertices[0]], b = projection.vertices[edge.vertices[1]]
      const preview = pathEdges.has(edge.id) && !selected.has(edge.id)
      return <line key={edge.id} data-loop-edge={candidateEdges && edge.id} data-edge-path={preview ? edgePath?.kind : undefined}
        x1={a.x} y1={a.y} x2={b.x} y2={b.y}
        stroke={selected.has(edge.id) ? '#fb923c' : preview ? '#bfdbfe' : '#67e8f9aa'}
        strokeWidth={selected.has(edge.id) ? 4 : preview ? 3 : 1.5} strokeDasharray={preview ? '5 3' : undefined} />
    })}
    {(selection.mode === 'vertex' || !!softWeights?.size) && mesh.vertices.map(vertex => {
      const p = projection.vertices[vertex.id]
      const weight = softWeights?.get(vertex.id) ?? 0, hard = selected.has(vertex.id) || weight === 1
      if (!visibleVertices.has(vertex.id) || p.depth < -1 || p.depth > 1 || selection.mode !== 'vertex' && !weight) return null
      return <circle key={vertex.id} cx={p.x} cy={p.y} r={hard ? 6 : 3.5 + weight}
        fill={hard ? '#fb923c' : weight ? '#fde68a' : '#67e8f9'} opacity={hard || !weight ? 1 : .4 + weight * .6} stroke="#08111e" strokeWidth="1.5" />
    })}
  </svg>
}
