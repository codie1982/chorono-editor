import type { PolyStage } from '../stack/polyStackSource'
import type { PolyEditRequest } from './editPolySource'
import { assertPolyEditRequest } from './editPolySource'
import { extrudeFace } from './extrudeFace'
import { insetFace } from './insetFace'
import { targetWeld } from './targetWeld'
import { moveVertices } from './moveVertices'
import { dissolveEdge } from './dissolveEdge'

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
    case 'extrude-face': {
      const before = input.mesh.faces.find(face => face.id === request.selectionIds[0])
      const next = extrudeFace(input, request.selectionIds[0], request.parameters.distance, operationId)
      if (next === input) return input
      const selected = input.mask && new Set(input.mask), cap = next.mesh.faces.find(face => face.id === before!.id)!
      if (selected) before!.corners.forEach((corner, i) => { if (selected.has(corner.vertexId)) selected.add(cap.corners[i].vertexId) })
      return { ...next, mask: selected ? Array.from(selected) : null }
    }
  }
}
