import type { PolyStage } from '../stack/polyStackSource'
import type { PolyEditRequest } from './editPolySource'
import { assertPolyEditRequest } from './editPolySource'
import { extrudeFace } from './extrudeFace'
import { insetFace } from './insetFace'
import { targetWeld } from './targetWeld'
import { moveVertices } from './moveVertices'
import { dissolveEdge } from './dissolveEdge'
import { connectEdges } from './connectEdges'
import { chamferEdges, filletEdges } from './chamferEdges'
import { capBorder, extrudeBoundary } from './boundaryExtrude'
import { bridgeFaces } from './bridgeFaces'

/** Shared native preview/replay interpreter for the finite version1 Edit Poly
 * wire operations. Validates requests and delegates all mathematics/attribute
 * ownership to the owning kernels. Identity returns the exact input; source,
 * UI history and persistence are not owned here. Extrude's existing parent-mask
 * transfer is retained; the other kernels return their own topology masks. */
export function applyPolyEdit(input: PolyStage, request: PolyEditRequest, operationId: string): PolyStage {
  assertPolyEditRequest(request)
  switch (request.kind) {
    case 'move-vertices': return moveVertices(input, request.selectionIds, request.parameters.offsets)
    case 'inset-face': return insetFace(input, request.selectionIds[0], request.parameters.distance, operationId)
    case 'target-weld': return targetWeld(input, request.selectionIds[0], request.selectionIds[1])
    case 'dissolve-edge': return dissolveEdge(input, request.selectionIds[0])
    case 'connect-edges': return connectEdges(input, request.selectionIds, operationId, request.parameters.count)
    case 'chamfer-edges': return chamferEdges(input, request.selectionIds, request.parameters.width, operationId)
    case 'fillet-edges': return filletEdges(input, request.selectionIds, request.parameters.radius, request.parameters.segments, operationId)
    case 'cap-border': return capBorder(input, request.selectionIds, operationId)
    case 'extrude-boundary': return extrudeBoundary(input, request.selectionIds, request.parameters.distance,
      request.parameters.direction, request.mode === 'border', operationId)
    case 'bridge': return bridgeFaces(input, request.mode, request.selectionIds, request.parameters.twist, operationId)
    case 'bevel-face':
    case 'extrude-face': {
      const before = input.mesh.faces.find(face => face.id === request.selectionIds[0])
      const next = extrudeFace(input, request.selectionIds[0], request.parameters.distance, operationId,
        request.kind === 'bevel-face' ? request.parameters.inset : 0,
        request.kind === 'bevel-face' ? request.parameters.capScale : 1)
      if (next === input) return input
      const selected = input.mask && new Set(input.mask), cap = next.mesh.faces.find(face => face.id === before!.id)!
      if (selected) before!.corners.forEach((corner, i) => { if (selected.has(corner.vertexId)) selected.add(cap.corners[i].vertexId) })
      return { ...next, mask: selected ? Array.from(selected) : null }
    }
  }
}
