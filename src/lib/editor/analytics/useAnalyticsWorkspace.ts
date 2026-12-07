'use client'
import { useEffect, useRef } from 'react'
import { editorAnalytics } from './browser'
import type { AnalyticsWorkspace } from './events'

/** Observe committed navigation from the first visible workspace onward.
 * Initial state and transitions before consent are never replayed. */
export function useAnalyticsWorkspace(workspace: AnalyticsWorkspace | null): void {
  const previous = useRef<AnalyticsWorkspace | undefined>(undefined)
  useEffect(() => {
    if (workspace === null) return
    const from = previous.current
    previous.current = workspace
    if (from) editorAnalytics.workspace(workspace, from)
  }, [workspace])
}
