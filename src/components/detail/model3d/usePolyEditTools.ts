import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ModelClipEditor } from '../ModelContentTimeline'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import { MAX_EDGE_CONNECTIONS, MAX_EDGE_FILLET_SEGMENTS, type PolyEditRequest } from '@/lib/model3d/modeling/poly/editPolySource'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import { makePolyEditCommand } from '@/lib/editor/geometryAuthoring/Model3DPolyEditActions'
import { makeModel3DMeshTransferCommand, type MeshTransferRequest } from '@/lib/editor/geometryAuthoring/Model3DMeshTransferActions'
import type { MeshTool } from './modelMeshTools'
import { useModelCommandPreview } from './useModelCommandPreview'

type PreviewMeshTool = Exclude<MeshTool, 'extrude-face' | 'select-linked'>
type PreviewRequest = Exclude<PolyEditRequest, { kind: 'extrude-face' | 'move-vertices' }> | MeshTransferRequest

/** Use one exclusive preview lease for local edits and element transfers.
 * Geometry and history are committed through the same commands as MCP.
 * Clear replaced component IDs and retain cap or weld survivor selection. */
export function usePolyEditTools(draft: EditorStateReturn, model: ModelClipEditor, selection: PolyEditSelection | null, enabled: boolean,
  onSelection: (selection: PolyEditSelection) => void) {
  const tool = useModelCommandPreview<{ operationId: string; request: PreviewRequest }>(draft, model, enabled, selection,
    (basis, { request, operationId }) => {
      if (!selection) throw new Error('Select mesh components.')
      const layerId = basis.layers[0].id
      if (request.kind === 'attach-object' || request.kind === 'detach-element') {
        if (request.kind === 'attach-object' && !request.sourceId) return null
        return makeModel3DMeshTransferCommand(basis, layerId, selection.objectId, request, operationId)
      }
      return makePolyEditCommand(basis, layerId, selection.objectId, request, operationId)
    }, ({ request }, result) => {
      if (!selection) return
      const object = result.layers[0].model3d?.modeling?.objects.find(item => item.id === selection.objectId)
      if (!object) return
      const ids = request.kind === 'target-weld' ? [request.selectionIds[1]]
        : request.kind === 'inset-face' || request.kind === 'bevel-face' ? request.selectionIds : []
      onSelection({ ...selection, sourceFingerprint: topologyFingerprint(objectMeshSnapshot(object)), ids })
    })
  return {
    ...tool,
    start: (kind: PreviewMeshTool) => {
      const request = selection && requestForSelection(kind, selection)
      return request ? tool.start({ operationId: `poly_${crypto.randomUUID().replaceAll('-', '')}`, request }) : false
    },
    updateRequest: (request: PreviewRequest) => {
      tool.updateActive(value => value.request.kind === request.kind ? { ...value, request } : value)
    },
    /** Reuse the active numeric preview for viewport samples and increments. */
    changeRequest: (change: (request: PreviewRequest) => PreviewRequest) => tool.updateActive(value => ({ ...value, request: change(value.request) })),
    adjustEdge: (direction: number, metres: number) => {
      const kind = tool.value?.request.kind
      if (kind !== 'connect-edges' && kind !== 'chamfer-edges' && kind !== 'fillet-edges') return false
      tool.updateActive(value => {
        const request = value.request
        if (request.kind === 'connect-edges') return { ...value, request: { ...request,
          parameters: { count: Math.max(1, Math.min(MAX_EDGE_CONNECTIONS, (request.parameters.count ?? 1) + direction)) } } }
        if (request.kind === 'fillet-edges') return { ...value, request: { ...request,
          parameters: { ...request.parameters, segments: Math.max(2, Math.min(MAX_EDGE_FILLET_SEGMENTS, request.parameters.segments + direction)) } } }
        if (request.kind === 'chamfer-edges') return { ...value, request: { ...request,
          parameters: { width: Math.max(0, Math.min(1000, request.parameters.width + direction * metres)) } } }
        return value
      })
      return true
    },
  }
}

/** Initialize identity values for adjustable tools and explicit selected IDs
 * for immediate previews. An empty Attach picker waits for a source choice. */
function requestForSelection(kind: PreviewMeshTool, { mode, ids }: PolyEditSelection): PreviewRequest | undefined {
  switch (kind) {
    case 'target-weld':
      if (mode === 'vertex' && ids.length === 2) return { kind, mode, selectionIds: [ids[0], ids[1]], parameters: {} }
      break
    case 'dissolve-edge':
      if (mode === 'edge' && ids.length === 1) return { kind, mode, selectionIds: [ids[0]], parameters: {} }
      break
    case 'connect-edges':
      if (mode === 'edge' && ids.length >= 2) return { kind, mode, selectionIds: ids, parameters: {} }
      break
    case 'inset-face':
      if (mode === 'polygon' && ids.length === 1) return { kind, mode, selectionIds: [ids[0]], parameters: { distance: 0 } }
      break
    case 'bevel-face':
      if (mode === 'polygon' && ids.length === 1) return { kind, mode, selectionIds: [ids[0]], parameters: { distance: 0, inset: 0, capScale: 1 } }
      break
    case 'extrude-boundary':
      if ((mode === 'edge' || mode === 'border') && ids.length) return { kind, mode, selectionIds: ids, parameters: { distance: 0, direction: 'normal' } }
      break
    case 'chamfer-edges':
      if (mode === 'edge' && ids.length) return { kind, mode, selectionIds: ids, parameters: { width: 0 } }
      break
    case 'fillet-edges':
      if (mode === 'edge' && ids.length) return { kind, mode, selectionIds: ids, parameters: { radius: 0, segments: 4 } }
      break
    case 'cap-border':
      if (mode === 'border' && ids.length) return { kind, mode, selectionIds: ids, parameters: {} }
      break
    case 'bridge':
      if ((mode === 'edge' || mode === 'border' || mode === 'polygon') && ids.length) return { kind, mode, selectionIds: ids, parameters: { twist: 0 } }
      break
    case 'attach-object':
      if (mode === 'element') return { kind, sourceId: '' }
      break
    case 'detach-element':
      if (mode === 'element' && ids.length) return { kind, faceIds: ids }
  }
}
