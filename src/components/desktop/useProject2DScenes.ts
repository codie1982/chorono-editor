'use client'

import { useMemo, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeUpdateCompositionCmd } from '@/lib/editor/commands-composition'
import type { HistoryState } from '@/lib/editor/history'
import {
  activateProject2DScene, MAX_PROJECT_2D_SCENES, project2DSceneList, renameActiveProject2DScene, renameInactiveProject2DScene, type Project2DPlayhead,
} from '@/lib/editor/session/Project2DWorkspace'
import { toast } from '@/lib/toast/toast'

/** Route tree commands to the active editor or the saved history of an inactive
 * 2D scene. Dialogs are scoped to the document in which they were opened. */
export function useProject2DScenes(editor: EditorStateReturn, canManage: boolean,
  readPlayhead: () => Project2DPlayhead, onOpen: (history: HistoryState) => void) {
  const [dialog, setDialog] = useState<{ id?: string; name: string; document: AbortSignal; onCreated?(id: string): void }>()
  const history = editor.committedHistory
  const scenes = useMemo(() => project2DSceneList(history), [history])
  const canEdit = () => canManage && !editor.isTransactionActive()
  return {
    scenes,
    canCreate: scenes.length < MAX_PROJECT_2D_SCENES,
    dialog: dialog && !dialog.document.aborted ? dialog : undefined,
    closeDialog: () => setDialog(undefined),
    create(onCreated?: (id: string) => void) {
      if (!canEdit() || scenes.length >= MAX_PROJECT_2D_SCENES) return
      const names = new Set(scenes.map(scene => scene.name.toLowerCase()))
      let number = scenes.length + 1
      while (names.has(`2d scene ${number}`)) number++
      setDialog({ name: `2D Scene ${number}`, document: editor.getDocumentSignal(), onCreated })
    },
    /** Return admission so a caller can open a source-local panel after the scene. */
    open(id: string): boolean {
      if (!canEdit()) return false
      try { onOpen(activateProject2DScene(editor.getCommittedHistory(), id, { playhead: readPlayhead() })); return true }
      catch (error) {
        toast.error('Could not open 2D scene', { detail: (error as Error).message })
        return false
      }
    },
    rename(id: string) {
      const scene = scenes.find(item => item.id === id)
      if (canEdit() && scene) setDialog({ id, name: scene.name, document: editor.getDocumentSignal() })
    },
    submitName(value: string): string | undefined {
      if (!dialog || dialog.document.aborted || !canEdit()) return 'Finish the current operation before editing the scene.'
      const history = editor.getCommittedHistory()
      try {
        if (!dialog.id) {
          const id = crypto.randomUUID()
          onOpen(activateProject2DScene(history, id, { name: value, playhead: readPlayhead() }))
          dialog.onCreated?.(id)
        }
        else if (scenes.some(scene => scene.id === dialog.id && scene.active)) {
          const composition = history.present.composition
          const name = renameActiveProject2DScene(history, value)
          if (name !== composition.id) editor.dispatchCommand(makeUpdateCompositionCmd({ ...composition, id: name }))
        } else {
          const next = renameInactiveProject2DScene(history, dialog.id, value)
          if (next !== history) editor.setProject2DWorkspace(next.workspace2D!)
        }
      } catch (error) { return (error as Error).message }
    },
  }
}
