'use client'

import { useCallback, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ChronoScene } from '@/lib/types'
import { makeScaleKeysCmd, scaledKeyTime, type EditorCommand, type ScaleKfItem } from '@/lib/editor/commands-keyframe'
import { parseTrackTarget } from '@/lib/timeline/TrackTargetParser'

export interface KeyGroupScale {
  begin(target?: string): boolean
  preview(pivot: number, factor: number): void
  apply(pivot: number, factor: number): void
  cancel(): void
}

type Gesture = { source: ChronoScene; document: AbortSignal; revision: number; items: ScaleKfItem[]; selection?: ReadonlySet<string> }

/** Capture the exact keys at the start of a ruler or property-range gesture.
 * Preview changes only the timeline geometry. Apply delegates to the atomic
 * key batch, preserving the current collision policy and one-step Undo. */
export function useTimelineKeyScale({ editor, timelineId, selection, playing, command, commit }: {
  editor: EditorStateReturn
  timelineId: string | null | undefined
  selection: ReadonlySet<string>
  playing: boolean
  command(items: ScaleKfItem[], pivot: number, factor: number): EditorCommand
  commit(command: EditorCommand): void
}) {
  const [previewMs, setPreviewMs] = useState<Record<string, number> | null>(null)
  const active = useRef<Gesture | null>(null)
  const cancel = useCallback(() => {
    const gesture = active.current
    if (!gesture) return
    active.current = null
    setPreviewMs(null)
    if (!gesture.document.aborted) editor.cancelTransaction({ preserveScene: editor.getRevision() !== gesture.revision })
  }, [editor.cancelTransaction, editor.getRevision])

  /** Start only if the committed keys, their owners and document are editable. */
  const begin = (target?: string) => {
    if (playing || !timelineId || editor.isTransactionActive()) return false
    const source = editor.getCommittedScene()
    const tracks = source.timelines.find(timeline => timeline.id === timelineId)?.tracks ?? []
    const items: ScaleKfItem[] = []
    const readOnly = new Set(source.layers.filter(layer => layer.locked || layer.frozen).map(layer => layer.id))
    for (const track of tracks) {
      if (target !== undefined && target !== track.target) continue
      const keys = target === undefined ? track.keyframes.filter(key => selection.has(key.id)) : track.keyframes
      if (!keys.length) continue
      const path = parseTrackTarget(track.target)
      if (path?.entityType === 'layer' && readOnly.has(path.entityId)) return false
      for (const key of keys) items.push({ timelineId, target: track.target, kfId: key.id, fromMs: key.timeMs })
    }
    if (items.length < 2) return false
    active.current = { source, document: editor.getDocumentSignal(), revision: editor.getRevision(), items,
      selection: target === undefined ? selection : undefined }
    editor.beginTransaction()
    return true
  }

  /** Guard against reset, an intervening commit or a replaced ruler selection. */
  const current = () => {
    const gesture = active.current
    if (gesture && !playing && editor.isTransactionActive() && !gesture.document.aborted
      && gesture.revision === editor.getRevision() && gesture.source === editor.getCommittedScene() && gesture.items[0].timelineId === timelineId
      && (!gesture.selection || gesture.selection === selection)) return gesture
    cancel()
    return null
  }

  const controls: KeyGroupScale = {
    begin, cancel,
    preview(pivot, factor) {
      const gesture = current()
      if (gesture) setPreviewMs(Object.fromEntries(gesture.items.map(item => [item.kfId, scaledKeyTime(item.fromMs, pivot, factor)])))
    },
    apply(pivot, factor) {
      const gesture = current()
      if (!gesture) return
      active.current = null
      setPreviewMs(null)
      commit(command(gesture.items, pivot, factor))
    },
  }
  return { controls, previewMs }
}
