'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
export { useInactiveSurface as useInactiveDetailSurface } from '@/components/ui/useInactiveSurface'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { ItemDetailSession } from '@/lib/editor/detail'

/** Own one temporary authoring session, never a new workspace mode. Committed
 * source is captured synchronously; resets close the draft, ordinary commits
 * invalidate Apply. Closing restores focus without changing source selection.
 * Cleanup belongs here, outside the dynamically mounted draft editor's StrictMode
 * replay. The browser's document lifetime remains the authoritative reset signal.
 */
export function useItemDetail(editor: EditorStateReturn) {
  const [session, setSession] = useState<ItemDetailSession | null>(null)
  const active = useRef<ItemDetailSession | null>(null)
  const latest = useRef(editor); latest.current = editor
  const restoreFocus = useRef<HTMLElement | null>(null)
  const open = useCallback((id: string) => {
    if (active.current && !active.current.document.aborted) throw new Error('Finish the open detail first. Apply, save a copy or cancel to return.')
    const current = latest.current
    if (current.isTransactionActive()) throw new Error('Finish the current pointer gesture first.')
    const next = new ItemDetailSession(current.getCommittedScene(), current.getRevision(), current.getDocumentSignal(), id)
    restoreFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    active.current = next
    setSession(next)
  }, [])
  const close = useCallback(() => {
    active.current?.close()
    active.current = null
    setSession(null)
    requestAnimationFrame(() => { if (restoreFocus.current?.isConnected) restoreFocus.current.focus({ preventScroll: true }) })
  }, [])
  useEffect(() => {
    if (!session) return
    const end = () => { if (active.current === session) close() }
    if (session.document.aborted) end()
    else session.document.addEventListener('abort', end, { once: true })
    return () => { session.document.removeEventListener('abort', end); session.close() }
  }, [session, close])
  return { session, open, close }
}
