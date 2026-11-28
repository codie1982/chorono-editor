'use client'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ModelClipEditor } from '../ModelContentTimeline'
import type { PolyStackEdit } from '@/lib/model3d/modeling/stack/polyStackActions'
import { makeModel3DStackCommand } from '@/lib/editor/geometryAuthoring/Model3DStackActions'
import { useModelCommandPreview } from './useModelCommandPreview'

/** Bind immediate row commands and cancellable parameter previews to the same
 * validated native command. Scope changes relinquish the preview lease. */
export function usePolyStackEditor(draft: EditorStateReturn, model: ModelClipEditor, objectId: string | undefined, enabled: boolean) {
  const tool = useModelCommandPreview<PolyStackEdit>(draft, model, enabled, objectId,
    (basis, edit) => makeModel3DStackCommand(basis, basis.layers[0].id, objectId!, edit), undefined, true)
  const execute = (edit: PolyStackEdit) => {
    if (!enabled || !objectId || draft.isTransactionActive()) return
    try {
      model.playback.handlePause()
      const basis = draft.getCommittedScene(), command = makeModel3DStackCommand(basis, basis.layers[0].id, objectId, edit)
      if (command) model.editor.dispatchCommand(command)
    } catch (error) { model.setError(error instanceof Error ? error.message : String(error)) }
  }
  return { ...tool, execute, reportError: (error: unknown) => model.setError(error instanceof Error ? error.message : String(error)) }
}
