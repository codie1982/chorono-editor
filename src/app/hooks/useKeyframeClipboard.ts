'use client'
import { useCallback, useEffect, useRef } from 'react'
import type { ChronoScene } from '@/lib/types'
import { makePasteKfCmd } from '@/lib/editor/commands-keyframe'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { KeyCollisionPolicy } from '@/lib/timeline/authoring/keyframeBatch'
import type { TimelineAuthoringContext } from '@/lib/timeline/authoring/TimelineAuthoringContext'
import { collectKeyframeClipboard, clipboardInsertions, type KeyframeClipboardEntry } from '@/lib/timeline/keyframeClipboard'

interface Params {
  scene: ChronoScene
  selectedKfIds: Set<string>
  selectedTimelineId: string | null
  /** Paste anchor */
  currentTimeMs: number
  collisionPolicy?: KeyCollisionPolicy
  context?: TimelineAuthoringContext
  onError?: (message: string) => void
  dispatchCommand: (cmd: EditorCommand) => void
}

interface ClipboardReturn {
  copySelected:   (scope?: ReadonlySet<string>) => void
  pasteAtPlayhead: (targets?: ReadonlySet<string>) => Set<string>
  hasItems:       () => boolean
}

/**
 * Copy / paste for keyframes, keyed off the current selection.
 *
 * Returned callbacks are STABLE (same identity across renders) so consuming
 * keyboard hooks don't re-attach listeners every render. We achieve this by
 * stashing the live params in a ref that is updated each render.
 */
export function useKeyframeClipboard(params: Params): ClipboardReturn {
  const clipboardRef = useRef<KeyframeClipboardEntry[]>([])
  const paramsRef    = useRef(params)
  useEffect(() => { paramsRef.current = params })

  const copySelected = useCallback((scope?: ReadonlySet<string>) => {
    const { selectedKfIds, selectedTimelineId, scene } = paramsRef.current
    const selection = scope ?? selectedKfIds
    if (selection.size === 0) return
    const collected = collectKeyframeClipboard(scene, selectedTimelineId, selection)
    if (collected.length === 0) return
    clipboardRef.current = collected
  }, [])

  const pasteAtPlayhead = useCallback((targets?: ReadonlySet<string>): Set<string> => {
    const { selectedTimelineId, currentTimeMs, dispatchCommand, scene } = paramsRef.current
    const entries = clipboardRef.current
    if (entries.length === 0) return new Set()

    try {
      const insertions = clipboardInsertions(scene, entries, selectedTimelineId, currentTimeMs, targets)
      dispatchCommand(makePasteKfCmd(insertions, { collisionPolicy: paramsRef.current.collisionPolicy, context: paramsRef.current.context }))
      return new Set(insertions.map(item => item.kf.id))
    }
    catch (error) { paramsRef.current.onError?.((error as Error).message); return new Set() }
  }, [])

  const hasItems = useCallback(() => clipboardRef.current.length > 0, [])

  return { copySelected, pasteAtPlayhead, hasItems }
}
