'use client'
import { useMemo } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ModelClipEditor } from '../ModelContentTimeline'
import { updatePrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { PolyStackEdit } from '@/lib/model3d/modeling/stack/polyStackActions'
import { makeModel3DStackCommand } from '@/lib/editor/geometryAuthoring/Model3DStackActions'
import { useModelCommandPreview } from './useModelCommandPreview'

/** Bind immediate row commands and cancellable parameter previews to the same
 * validated native command. Render staged attributes on the evaluated frame,
 * including keyed placement and material values. Scope changes release the lease. */
export function usePolyStackEditor(draft: EditorStateReturn, model: ModelClipEditor, objectId: string | undefined, enabled: boolean, commandEnabled = enabled) {
  const tool = useModelCommandPreview<PolyStackEdit>(draft, model, enabled, objectId,
    (basis, edit) => makeModel3DStackCommand(basis, basis.layers[0].id, objectId!, edit), undefined, true)
  const sampled = model.previewLayer.model3d, prepared = tool.data
  const data = useMemo(() => {
    const modeling = prepared?.modeling
    const edited = modeling?.objects.find(object => object.id === objectId)
    if (!prepared || !modeling || !edited || !sampled?.modeling?.objects.some(object => object.id === edited.id)) return
    // The command is based on authored source. Borrow its staged stack (including
    // any UV output attributes) without replacing the pose being displayed.
    return updatePrimitive({ ...sampled, version: prepared.version, modeling: { ...sampled.modeling, version: modeling.version } },
      edited.id, object => ({ ...object, editPoly: edited.editPoly, modifierStack: edited.modifierStack }))
  }, [sampled, prepared, objectId])
  const execute = (edit: PolyStackEdit) => {
    if (!commandEnabled || !objectId || draft.isTransactionActive()) return
    try {
      model.playback.handlePause()
      const basis = draft.getCommittedScene(), command = makeModel3DStackCommand(basis, basis.layers[0].id, objectId, edit)
      if (command) model.editor.dispatchCommand(command)
      return Boolean(command)
    } catch (error) { model.setError(error instanceof Error ? error.message : String(error)) }
  }
  /** Add a type from the registered modifier choices. The stack validates it
   * and reports incompatible settings or geometry before publishing. */
  const add = (type: string) => {
    const id = `mod_${crypto.randomUUID().replaceAll('-', '')}`
    return execute({ kind: 'add', type: type as Extract<PolyStackEdit, { kind: 'add' }>['type'], id }) ? id : undefined
  }
  return { ...tool, data, execute, add, reportError: (error: unknown) => model.setError(error instanceof Error ? error.message : String(error)) }
}
