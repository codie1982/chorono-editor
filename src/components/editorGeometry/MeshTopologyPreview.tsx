'use client'

import { useMemo } from 'react'
import { computeMesh2DLocalBounds } from '@/lib/geometry/mesh2d/Mesh2DGeometryQueries'
import { MeshFaceTopology } from '@/lib/geometry/mesh2d/selection/MeshFaceTopology'
import type { MeshTopologyAction } from '../canvas/mesh2d/topologyActions'

/** Show the same validated local-pixel candidate that Apply will dispatch.
 * Logical polygons omit renderer diagonals. Use counts for very dense meshes
 * so the inspector never creates an unbounded SVG string on pointer changes. */
function preparePreview(action: MeshTopologyAction) {
  try {
    const geometry = action.preview!()
    const bounds = computeMesh2DLocalBounds(geometry)
    if (!bounds || !bounds.width || !bounds.height) throw new Error('Cannot display an empty mesh.')
    const { positions, topology } = geometry
    const vertices = topology.vertexIds.length
    const faces = topology.triangleIndices.length / 3 - (topology.quadIndices?.length ?? 0) / 4
    const path = faces > 4096 ? undefined : new MeshFaceTopology(geometry).faces.map(face =>
      'M' + face.vertices.map(index => positions[2 * index] + ',' + positions[2 * index + 1]).join('L') + 'Z'
    ).join('')
    return { vertices, faces, path, viewBox: [bounds.x, bounds.y, bounds.width, bounds.height].join(' ') }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/** A rejected draft remains editable. Cancel drops only the local intent. */
export function MeshTopologyPreview({ action, cancel }: { action: MeshTopologyAction; cancel(): void }) {
  const candidate = useMemo(() => preparePreview(action), [action])
  return <div data-editor-input-scope className="space-y-2" aria-label={action.label + ' preview'} role="group">
    {'error' in candidate ? <p role="alert" className="text-amber-200">{candidate.error}</p> : <>
      {candidate.path && <svg viewBox={candidate.viewBox} aria-hidden="true" className="h-28 w-full rounded bg-gray-950 p-2">
        <path d={candidate.path} fill="currentColor" fillOpacity=".15" stroke="currentColor"
          className="text-sky-300" vectorEffect="non-scaling-stroke" />
      </svg>}
      <p role="status" className="text-gray-300">{action.label} · {candidate.vertices} vertices · {candidate.faces} faces</p>
    </>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="min-h-8 rounded border border-gray-600 px-3 focus-visible:outline-sky-300"
        onClick={cancel}>Cancel</button>
      <button type="button" aria-label={'Apply ' + action.label} disabled={'error' in candidate || action.disabled}
        className="min-h-8 rounded bg-blue-700 px-3 text-white hover:bg-blue-600 focus-visible:outline-sky-300 disabled:opacity-40"
        onClick={() => { action.onSelect(); cancel() }}>Apply</button>
    </div>
  </div>
}
