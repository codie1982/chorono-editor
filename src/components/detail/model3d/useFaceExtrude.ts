'use client'
import { makeFaceExtrudeCommand } from '@/lib/editor/geometryAuthoring/Model3DExtrudeActions'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ModelClipEditor } from '../ModelContentTimeline'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import { useModelCommandPreview } from './useModelCommandPreview'

/** Bind one-face selection and stable operation ID to the shared numerical
 * preview lease. Commit retains the logical cap selection and its new topology. */
export function useFaceExtrude(draft: EditorStateReturn, model: ModelClipEditor, selection: PolyEditSelection | null,
  enabled: boolean, onSelection: (selection: PolyEditSelection) => void) {
  const tool = useModelCommandPreview<{ operationId: string; distance: number }>(draft, model, enabled, selection,
    (basis, value) => {
      if (!selection || selection.mode !== 'polygon' || selection.ids.length !== 1) throw new Error('Select one face.')
      return makeFaceExtrudeCommand(basis, basis.layers[0].id, selection.objectId, selection.ids[0], value.distance, value.operationId)
    }, (_, result) => {
      const object = result.layers[0].model3d!.modeling!.objects.find(object => object.id === selection!.objectId)!
      onSelection({ ...selection!, sourceFingerprint: topologyFingerprint(objectMeshSnapshot(object)) })
    })
  return { ...tool, distance: tool.value?.distance ?? 0,
    start: () => tool.start({ operationId: `ext_${crypto.randomUUID().replaceAll('-', '')}`, distance: 0 }),
    update: (distance: number) => { if (tool.value) tool.update({ ...tool.value, distance }) } }
}
