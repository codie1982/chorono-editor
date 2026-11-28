'use client'

import { useEffect, useSyncExternalStore } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { particleSessionForDocument } from '@/lib/particles/editor/ParticleDocumentSessions'

/** Borrow the workspace document owner; runtime revisions invalidate drawing, never source/history. */
export function useParticleSimulationSession(editor: EditorStateReturn) {
  const session = particleSessionForDocument(editor.getDocumentSignal())
  const revision = useSyncExternalStore(session.subscribe, session.getRevision, session.getRevision)
  useEffect(() => editor.subscribeCommitted(scene => session.reconcile(scene)), [editor.subscribeCommitted, session])
  return { session, revision }
}
