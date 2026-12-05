'use client'
import { useEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'

interface Preview<T> { basis: ChronoScene; scope: unknown; value: T; command: EditorCommand | null; result: ChronoScene; error?: string }
interface PreviewHost {
  playback: { handlePause(): void }
  editor: { commitTransaction(command: EditorCommand): void }
  commandForLayer(next: Layer, basis: ChronoScene): EditorCommand
  setError(message: string): void
}

/** Shared Extrude/stack numeric preview lifecycle. Owns an exclusive draft
 * lease; all samples are prepared from entry source. Failed samples retain the
 * last good geometry and block Commit. Enter flushes numeric blur then commits
 * once; Esc/Cancel, scope changes, stale source and unmount publish no history.
 * Nested dialogs and menus own their Enter and Escape keys while focused.
 * Prepared commands and dense preview data never enter ordinary scene JSON. */
export function useModelCommandPreview<T>(draft: EditorStateReturn, model: PreviewHost, enabled: boolean, scope: unknown,
  prepare: (basis: ChronoScene, value: T) => EditorCommand | null, onCommitted?: (value: T, result: ChronoScene) => void, armOnEnter = false) {
  const [preview, setPreview] = useState<Preview<T>>()
  const current = useRef(preview); current.current = preview
  const publish = (next: Preview<T> | undefined) => { current.current = next; setPreview(next) }
  const cancel = () => { publish(undefined); draft.cancelTransaction() }
  const sample = (entry: Preview<T>, value: T) => {
    try {
      const command = prepare(entry.basis, value), result = command?.execute(entry.basis) ?? entry.basis
      model.commandForLayer(result.layers[0], entry.basis)
      publish({ ...entry, value, command, result, error: undefined })
    } catch (error) { publish({ ...entry, value, error: error instanceof Error ? error.message : String(error) }) }
  }
  const start = (value: T) => {
    if (!enabled || draft.isTransactionActive()) return false
    model.playback.handlePause(); draft.beginTransaction()
    const basis = draft.getCommittedScene()
    sample({ basis, scope, value, command: null, result: basis }, value)
    return true
  }
  const update = (value: T) => { const entry = current.current; entry ? sample(entry, value) : start(value) }
  /** Change a currently armed preview using the live value, including samples
   * delivered before React has rendered the previous pointer event. */
  const updateActive = (change: (value: T) => T) => {
    const entry = current.current
    if (entry) sample(entry, change(entry.value))
  }
  /** Read active ownership immediately, including cancellation before the next render. */
  const activeValue = () => current.current?.value
  const commit = () => {
    const active = current.current
    if (!active || active.error) return
    try {
      if (!enabled || scope !== active.scope || draft.getCommittedScene() !== active.basis) throw new Error('The model source changed. Restart the preview.')
      if (!active.command) { cancel(); return }
      model.editor.commitTransaction(active.command)
      publish(undefined); onCommitted?.(active.value, active.result)
    } catch (error) { cancel(); model.setError(error instanceof Error ? error.message : String(error)) }
  }
  useEffect(() => {
    if (preview && (!enabled || scope !== preview.scope || draft.getCommittedScene() !== preview.basis)) cancel()
  }, [enabled, scope, preview, draft.scene])
  useEffect(() => () => { if (current.current) draft.cancelTransaction() }, [draft.cancelTransaction])
  useEffect(() => {
    if (!enabled) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'Enter') return
      if (event.target instanceof HTMLElement && event.target.closest('[role="menu"], [role="dialog"], dialog')) return
      if (!current.current && !(armOnEnter && event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.closest('[data-model-command-preview]'))) return
      if (event.key === 'Enter' && event.target instanceof HTMLElement && event.target.closest('button,select,input[type=checkbox]')) return
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur()
      event.preventDefault(); event.stopImmediatePropagation()
      if (current.current) event.key === 'Escape' ? cancel() : commit()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  return { active: !!preview, value: preview?.value, data: preview?.result.layers[0].model3d, error: preview?.error, hasChange: !!preview?.command && !preview.error, start, update, updateActive, activeValue, commit, cancel }
}
