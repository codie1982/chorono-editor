'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeUpdateCompositionCmd } from '@/lib/editor/commands-composition'
import type { HistoryState } from '@/lib/editor/history'
import { assetSourcePool, type AssetSourceLease } from '@/lib/asset/sources/AssetSourcePool'
import {
  activateProject2DScene, duplicateProject2DScene, MAX_PROJECT_2D_SCENES, project2DSceneList, removeProject2DScene,
  renameActiveProject2DScene, renameInactiveProject2DScene, restoreProject2DScene,
  type Project2DPlayhead, type Project2DSceneSettings, type RemovedProject2DScene,
} from '@/lib/editor/session/Project2DWorkspace'
import { toast } from '@/lib/toast/toast'

/** Route tree commands to the active editor or the saved history of an inactive
 * 2D scene. Dialogs are scoped to the document in which they were opened. */
export function useProject2DScenes(editor: EditorStateReturn, canManage: boolean,
  readPlayhead: () => Project2DPlayhead, onOpen: (history: HistoryState, openEditor?: boolean) => void) {
  const [dialog, setDialog] = useState<{ id?: string; name: string; document: AbortSignal; onCreated?(id: string): void }>()
  const removal = useRef<{ leases: AssetSourceLease[]; timeout?: number; notice?: string }>()
  const history = editor.committedHistory
  const scenes = useMemo(() => project2DSceneList(history), [history])
  const canEdit = () => canManage && !editor.isTransactionActive()
  /** Retain source bytes only during the organizer's temporary Undo window. */
  const clearRemoval = () => {
    const pending = removal.current
    if (!pending) return
    removal.current = undefined
    window.clearTimeout(pending.timeout)
    if (pending.notice) toast.dismiss(pending.notice)
    pending.leases.forEach(lease => lease.release())
  }
  useEffect(() => () => clearRemoval(), [])

  /** Undo restores this entry into the live organizer without reverting edits
   * made in the surviving document after the removal. */
  const offerRestore = (removed: RemovedProject2DScene, name: string) => {
    const pending = removal.current!
    const signal = editor.getDocumentSignal()
    const duration = 15_000
    pending.timeout = window.setTimeout(clearRemoval, duration)
    pending.notice = toast.success(`Deleted “${name}”.`, { duration, action: { label: 'Undo', onClick: () => {
      if (removal.current !== pending || signal.aborted || !canEdit()) return
      try { editor.setProject2DWorkspace(restoreProject2DScene(editor.getCommittedHistory(), removed)); clearRemoval() }
      catch (error) { toast.error('Could not restore 2D scene', { detail: (error as Error).message }) }
    } } })
  }
  return {
    scenes,
    canCreate: scenes.length < MAX_PROJECT_2D_SCENES,
    canRemove: scenes.length > 1,
    dialog: dialog && !dialog.document.aborted ? dialog : undefined,
    closeDialog: () => setDialog(undefined),
    create(onCreated?: (id: string) => void) {
      if (!canEdit() || scenes.length >= MAX_PROJECT_2D_SCENES) return
      setDialog({ name: '', document: editor.getDocumentSignal(), onCreated })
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
    duplicate(id: string) {
      if (!canEdit()) return
      try {
        editor.setProject2DWorkspace(duplicateProject2DScene(editor.getCommittedHistory(), id, crypto.randomUUID()))
      } catch (error) { toast.error('Could not duplicate 2D scene', { detail: (error as Error).message }) }
    },
    remove(id: string) {
      if (!canEdit()) return
      const scene = scenes.find(entry => entry.id === id)
      if (!scene || scenes.length < 2 || !confirm(`Delete “${scene.name}” from this project?`)) return
      try {
        const current = editor.getCommittedHistory()
        const next = removeProject2DScene(current, id, readPlayhead())
        const saved = next.removed.entry.history
        clearRemoval()
        removal.current = { leases: Array.from(new Set([saved.present, ...saved.past, ...saved.future].map(snapshot => snapshot.assets)),
          assets => assetSourcePool.retainAssets(assets)) }
        if (next.history.workspace2D!.activeId === current.workspace2D?.activeId) editor.setProject2DWorkspace(next.history.workspace2D!)
        else onOpen(next.history, false)
        offerRestore(next.removed, scene.name)
      } catch (error) {
        clearRemoval()
        toast.error('Could not delete 2D scene', { detail: (error as Error).message })
      }
    },
    submitName(value: string, settings?: Project2DSceneSettings): string | undefined {
      if (!dialog || dialog.document.aborted || !canEdit()) return 'Finish the current operation before editing the scene.'
      const history = editor.getCommittedHistory()
      try {
        if (!dialog.id) {
          const id = crypto.randomUUID()
          onOpen(activateProject2DScene(history, id, { name: value, playhead: readPlayhead(), settings }))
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
