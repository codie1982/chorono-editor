'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeUpdateCompositionCmd } from '@/lib/editor/commands-composition'
import type { AuthoringStamp } from '@/lib/types/authoring'
import type { HistoryState } from '@/lib/editor/history'
import { assetSourcePool, type AssetSourceLease } from '@/lib/asset/sources/AssetSourcePool'
import {
  activateProject2DScene, duplicateProject2DScene, MAX_PROJECT_2D_SCENES, project2DSceneList, removeProject2DScene,
  renameActiveProject2DScene, renameInactiveProject2DScene, restoreProject2DScene,
  type Project2DEdit, type Project2DPlayhead, type Project2DSceneSettings, type RemovedProject2DScene,
} from '@/lib/editor/session/Project2DWorkspace'
import { toast } from '@/lib/toast/toast'

/** Route tree commands to the active editor or the saved history of an inactive
 * 2D scene. Dialogs are scoped to the document in which they were opened. */
export function useProject2DScenes(editor: EditorStateReturn, canManage: boolean,
  readPlayhead: () => Project2DPlayhead, onOpen: (history: HistoryState, openEditor?: boolean) => void) {
  const [dialog, setDialog] = useState<{ id?: string; name: string; document: AbortSignal; onCreated?(id: string): void }>()
  const removal = useRef<{ removed: RemovedProject2DScene; signal: AbortSignal; expiresAt: number; leases: AssetSourceLease[]; timeout?: number; notice?: string }>()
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

  /** Reattach only the entry retained by this project's current Undo notice.
   * The saved history is pinned until restore, expiry or editor teardown. */
  const restore = (id: string) => {
    const pending = removal.current
    if (!pending || pending.signal.aborted || pending.removed.entry.id !== id || Date.now() >= pending.expiresAt) {
      throw new Error('The 2D scene restore window has expired or belongs to another document.')
    }
    editor.setProject2DWorkspace(restoreProject2DScene(editor.getCommittedHistory(), pending.removed))
    clearRemoval()
  }

  /** Shared organizer owner for native dialogs and standalone Desktop calls.
   * Keep rename in the target history and the short removal window outside it.
   * Only the visible React dialog asks the user to confirm its delete action. */
  const edit = (change: Project2DEdit, stamp?: AuthoringStamp) => {
    if (!canEdit()) throw new Error('Finish the current operation before editing the scene.')
    const current = editor.getCommittedHistory()
    if (change.operation === 'create') {
      const id = crypto.randomUUID()
      onOpen(activateProject2DScene(current, id, { name: change.name, playhead: readPlayhead(), settings: change.settings }))
      return { id }
    }
    const { id } = change
    if (change.operation === 'restore') { restore(id); return { id } }
    const target = project2DSceneList(current).find(scene => scene.id === id)
    if (!target) throw new Error('The 2D scene no longer exists.')
    if (change.operation === 'duplicate') {
      const copyId = crypto.randomUUID()
      editor.setProject2DWorkspace(duplicateProject2DScene(current, id, copyId))
      return { id: copyId }
    }
    if (change.operation === 'rename') {
      if (target.active) {
        const composition = current.present.composition
        const name = renameActiveProject2DScene(current, change.name)
        if (name !== composition.id) {
          const command = makeUpdateCompositionCmd({ ...composition, id: name })
          editor.dispatchCommand(stamp ? { ...command, authoring: { ...command.authoring, stamp } } : command)
        }
      } else {
        const next = renameInactiveProject2DScene(current, id, change.name)
        if (next !== current) editor.setProject2DWorkspace(next.workspace2D!)
      }
      return { id }
    }
    if (change.operation !== 'remove') throw new Error('Unknown 2D scene operation.')
    const { history: next, removed } = removeProject2DScene(current, id, readPlayhead())
    const saved = removed.entry.history
    const leases: AssetSourceLease[] = []
    try {
      for (const assets of Array.from(new Set([saved.present, ...saved.past, ...saved.future].map(snapshot => snapshot.assets)))) {
        leases.push(assetSourcePool.retainAssets(assets))
      }
      if (next.workspace2D!.activeId === current.workspace2D?.activeId) editor.setProject2DWorkspace(next.workspace2D!)
      else onOpen(next, false)
    } catch (error) { leases.forEach(lease => lease.release()); throw error }
    clearRemoval()
    const duration = 15_000
    const pending: NonNullable<typeof removal.current> = {
      signal: editor.getDocumentSignal(), removed, leases, expiresAt: Date.now() + duration,
    }
    removal.current = pending
    pending.timeout = window.setTimeout(clearRemoval, duration)
    pending.notice = toast.success(`Deleted “${target.name}”.`, { duration, action: { label: 'Undo', onClick: () => {
      if (removal.current !== pending || pending.signal.aborted || !canEdit()) return
      try { restore(id) }
      catch (error) { toast.error('Could not restore 2D scene', { detail: (error as Error).message }) }
    } } })
    return { id, restoreUntilMs: pending.expiresAt }
  }
  return {
    scenes, edit,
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
        edit({ operation: 'duplicate', id })
      } catch (error) { toast.error('Could not duplicate 2D scene', { detail: (error as Error).message }) }
    },
    remove(id: string) {
      if (!canEdit()) return
      const scene = scenes.find(entry => entry.id === id)
      if (!scene || scenes.length < 2 || !confirm(`Delete “${scene.name}” from this project?`)) return
      try { edit({ operation: 'remove', id }) }
      catch (error) { toast.error('Could not delete 2D scene', { detail: (error as Error).message }) }
    },
    submitName(value: string, settings?: Project2DSceneSettings): string | undefined {
      if (!dialog || dialog.document.aborted || !canEdit()) return 'Finish the current operation before editing the scene.'
      try {
        if (dialog.id) edit({ operation: 'rename', id: dialog.id, name: value })
        else {
          const { id } = edit({ operation: 'create', name: value, settings })
          dialog.onCreated?.(id)
        }
      } catch (error) { return (error as Error).message }
    },
  }
}
