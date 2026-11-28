import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ModelClipEditor } from '../ModelContentTimeline'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import type { PolyEditRequest } from '@/lib/model3d/modeling/poly/editPolySource'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import { makePolyEditCommand } from '@/lib/editor/geometryAuthoring/Model3DPolyEditActions'
import { useModelCommandPreview } from './useModelCommandPreview'

/** Bind Q1-D tools to the existing exclusive numeric preview lease and native
 * command. Explicit selection order gives Target Weld source→target. Inset
 * retains its cap, Weld selects its survivor, Dissolve clears the removed edge.
 * Source changes, Escape, Cancel and invalid results preserve source/history. */
export function usePolyEditTools(draft: EditorStateReturn, model: ModelClipEditor, selection: PolyEditSelection | null, enabled: boolean,
  onSelection: (selection: PolyEditSelection) => void) {
  const tool = useModelCommandPreview<{ operationId: string; request: PolyEditRequest }>(draft, model, enabled, selection,
    (basis, value) => {
      if (!selection) throw new Error('Select mesh components.')
      return makePolyEditCommand(basis, basis.layers[0].id, selection.objectId, value.request, value.operationId)
    }, (value, result) => {
      const object = result.layers[0].model3d!.modeling!.objects.find(object => object.id === selection!.objectId)!, request = value.request
      onSelection({ ...selection!, sourceFingerprint: topologyFingerprint(objectMeshSnapshot(object)),
        ids: request.kind === 'target-weld' ? [request.selectionIds[1]] : request.kind === 'dissolve-edge' ? [] : request.selectionIds })
    })
  const start = (kind: 'target-weld' | 'dissolve-edge' | 'inset-face') => {
    if (!selection || selection.mode !== (kind === 'target-weld' ? 'vertex' : kind === 'dissolve-edge' ? 'edge' : 'polygon') || selection.ids.length !== (kind === 'target-weld' ? 2 : 1)) return
    const ids = selection.ids, request: PolyEditRequest = kind === 'target-weld' ? { kind, mode: 'vertex', selectionIds: [ids[0], ids[1]], parameters: {} }
      : kind === 'dissolve-edge' ? { kind, mode: 'edge', selectionIds: [ids[0]], parameters: {} } : { kind, mode: 'polygon', selectionIds: [ids[0]], parameters: { distance: 0 } }
    tool.start({ operationId: `poly_${crypto.randomUUID().replaceAll('-', '')}`, request })
  }
  return { ...tool, start, updateDistance: (distance: number) => {
    if (tool.value?.request.kind === 'inset-face') tool.update({ ...tool.value, request: { ...tool.value.request, parameters: { distance } } })
  } }
}
