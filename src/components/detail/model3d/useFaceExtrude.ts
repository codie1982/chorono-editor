'use client'
import { makeFaceExtrudeCommand } from '@/lib/editor/geometryAuthoring/Model3DExtrudeActions'
import { useEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ModelClipEditor } from '../ModelContentTimeline'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import type { ChronoScene } from '@/lib/types'
import type { Model3DData } from '@/lib/model3d/types'
import { appendFaceExtrude } from '@/lib/model3d/modeling/poly/editPolyActions'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'

interface ExtrudePreview {
  readonly basis: ChronoScene
  readonly selection: PolyEditSelection
  readonly operationId: string
  readonly distance: number
  readonly data?: Model3DData
  readonly error?: string
}

/** Own an exclusive, cancellable one-face preview using the existing draft
 * transaction lease. Preview data stays outside source/history. Numeric and
 * scrub changes always restart from the entry snapshot. Commit validates that
 * snapshot and publishes one native command, while Cancel/zero publish none.
 * Selection, workspace, stale source or unmount cancels the owned preview. */
export function useFaceExtrude(draft: EditorStateReturn, model: ModelClipEditor, selection: PolyEditSelection | null,
  enabled: boolean, onSelection: (selection: PolyEditSelection) => void) {
  const [preview, setPreview] = useState<ExtrudePreview>()
  const current = useRef(preview)
  current.current = preview
  const cancel = () => { current.current = undefined; draft.cancelTransaction(); setPreview(undefined) }
  useEffect(() => {
    if (preview && (!enabled || selection !== preview.selection || draft.getCommittedScene() !== preview.basis)) cancel()
  }, [enabled, selection, preview, draft.scene])
  useEffect(() => () => { if (current.current) draft.cancelTransaction() }, [draft.cancelTransaction])

  const start = () => {
    if (!enabled || !selection || selection.mode !== 'polygon' || selection.ids.length !== 1 || draft.isTransactionActive()) return
    model.playback.handlePause()
    draft.beginTransaction()
    setPreview({ basis: draft.getCommittedScene(), selection, operationId: `ext_${crypto.randomUUID().replaceAll('-', '')}`, distance: 0 })
  }
  const update = (distance: number) => {
    if (!preview) return
    try {
      const source = preview.basis.layers[0].model3d!
      const data = appendFaceExtrude(source, preview.selection.objectId, preview.selection.ids[0], distance, preview.operationId)
      model.commandForLayer({ ...preview.basis.layers[0], model3d: data }, preview.basis)
      const next = { ...preview, distance, data, error: undefined }
      current.current = next; setPreview(next)
    } catch (error) {
      const next = { ...preview, distance, data: undefined, error: error instanceof Error ? error.message : String(error) }
      current.current = next; setPreview(next)
    }
  }
  const commit = () => {
    const active = current.current
    if (!active || active.error) return
    const source = active.basis.layers[0].model3d!
    try {
      if (!enabled || selection !== active.selection || draft.getCommittedScene() !== active.basis) throw new Error('The Extrude source changed. Restart the preview.')
      const result = appendFaceExtrude(source, active.selection.objectId, active.selection.ids[0], active.distance, active.operationId)
      if (result === source) { cancel(); return }
      const command = makeFaceExtrudeCommand(active.basis, active.basis.layers[0].id, active.selection.objectId,
        active.selection.ids[0], active.distance, active.operationId)
      if (!command) { cancel(); return }
      model.editor.commitTransaction(command)
      setPreview(undefined)
      const object = result.modeling!.objects.find(object => object.id === active.selection.objectId)!
      onSelection({ ...active.selection, sourceFingerprint: topologyFingerprint(evaluatePolyObject(object).mesh) })
    } catch (error) {
      cancel()
      model.setError(error instanceof Error ? error.message : String(error))
    }
  }
  useEffect(() => {
    if (!preview) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'Enter') return
      if (event.key === 'Enter' && event.target instanceof HTMLElement && event.target.closest('button,select,input[type=checkbox]')) return
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur()
      event.preventDefault(); event.stopImmediatePropagation()
      event.key === 'Escape' ? cancel() : commit()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  return { active: !!preview, distance: preview?.distance ?? 0, error: preview?.error,
    data: preview?.data, start, update, commit, cancel }
}
