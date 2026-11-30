'use client'

import type { ModelUvFaceTarget } from '@/lib/model3d/inspection/types'
import type { ModelUvScreenFace } from '@/lib/model3d/inspection/modelUvLayout'
import { distToSegmentSq } from '@/lib/geometry/segmentDistance'
import type { SelectionMode } from '@/lib/selection/selectionGesture'
import type { UvComponentMode, UvTopology } from '@/lib/model3d/uv/uvTopology'

export interface ModelUvViewportSelection {
  target: ModelUvFaceTarget
  topology: UvTopology
  mode: UvComponentMode
  selected: readonly string[]
  faceIds: ReadonlySet<string>
  picking: boolean
  onPick(ids: readonly string[], mode: SelectionMode): void
}

/** Resolve an already hit face to a UV component in CSS pixels. Point and edge
 * selection snap only within twelve pixels and never choose a hidden face. */
export function uvViewportComponent(selection: ModelUvViewportSelection, faceId: string,
  projected: ModelUvScreenFace | undefined, x: number, y: number): string | undefined {
  const { topology, mode } = selection
  if (mode === 'face') return faceId
  if (mode === 'island') return topology.faceIsland.get(faceId)
  const face = topology.faces.get(faceId)
  if (!face || !projected) return
  let closest: string | undefined, distance = 12 * 12
  projected.corners.forEach((a, i) => {
    const b = projected.corners[(i + 1) % projected.corners.length]
    const d = mode === 'edge' ? distToSegmentSq(x, y, a.x, a.y, b.x, b.y).dSq : (x - a.x) ** 2 + (y - a.y) ** 2
    if (d > distance) return
    distance = d
    closest = mode === 'edge' ? face.edges[i] : face.corners[i].pointId
  })
  return closest
}

/** Draw view-only component highlights and seam guides over the live canvas.
 * Faces that cross the near plane are excluded by the screen adapter. */
export function ModelUvViewportOverlay({ selection, faces, width, height }: {
  selection: ModelUvViewportSelection
  faces: readonly ModelUvScreenFace[]
  width: number; height: number
}) {
  const selected = new Set(selection.selected), { mode, topology, faceIds } = selection
  const selectedFaces: string[] = [], selectedEdges: string[] = [], seams: string[] = [], cuts: string[] = []
  const points: { id: string; x: number; y: number }[] = []
  for (const { id, corners } of faces) {
    const face = topology.faces.get(id)
    if (!face) continue
    const signedArea = corners.reduce((sum, a, i) => {
      const b = corners[(i + 1) % corners.length]
      return sum + a.x * b.y - b.x * a.y
    }, 0)
    if (!(signedArea < 0)) continue
    if ((mode === 'face' || mode === 'island') && faceIds.has(id)) selectedFaces.push(`M${corners.map(p => `${p.x} ${p.y}`).join('L')}Z`)
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length], edge = face.edges[i], line = `M${a.x} ${a.y}L${b.x} ${b.y}`
      if (topology.seams.has(edge)) seams.push(line)
      if (topology.cuts.has(edge)) cuts.push(line)
      if (mode === 'edge' && selected.has(edge)) selectedEdges.push(line)
      if (mode === 'point' && selected.has(face.corners[i].pointId)) points.push(a)
    })
  }
  return <svg aria-label="UV viewport selection" data-uv-selection={selection.selected.join(' ')}
    className="pointer-events-none absolute inset-0" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
    <path d={selectedFaces.join('')} fill="#fbbf2438" stroke="#fbbf24" strokeWidth={1.5} />
    <path d={seams.join('')} fill="none" stroke="#f472b6" strokeWidth={2} strokeDasharray="5 3" />
    <path d={cuts.join('')} fill="none" stroke="#22d3ee" strokeWidth={2} />
    <path d={selectedEdges.join('')} fill="none" stroke="#fbbf24" strokeWidth={3} />
    {points.map(point => <circle key={point.id} cx={point.x} cy={point.y} r={4} fill="#fbbf24" stroke="#111827" />)}
  </svg>
}
