'use client'

import { useEffect, useRef } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'

/** Own one preview transaction from a committed baseline. The editor host
 * validates both preview and commit. Unmount restores any owned preview. */
export function useCurveCommandPreview(editor: EditorStateReturn) {
  const pending = useRef<{ command: EditorCommand; cancel(): void } | null>(null)
  useEffect(() => () => pending.current?.cancel(), [])
  const cancel = () => {
    pending.current?.cancel()
    pending.current = null
  }
  return {
    cancel,
    show(command: EditorCommand) {
      cancel()
      if (editor.isTransactionActive()) throw new Error('Finish the active edit before previewing the curve.')
      const scene = command.execute(editor.getCommittedScene())
      editor.beginTransaction()
      pending.current = { command, cancel: editor.cancelTransaction }
      try { editor.previewTransaction(scene) }
      catch (failure) { cancel(); throw failure }
    },
    commit() {
      const edit = pending.current
      if (!edit || !editor.isTransactionActive()) throw new Error('The preview was closed. Refresh it before applying.')
      editor.commitTransaction(edit.command)
      pending.current = null
    },
  }
}
