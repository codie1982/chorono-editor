'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { Timeline } from '@/lib/types'
import { useKeyframeClipboard } from '@/app/hooks/useKeyframeClipboard'
import type { TimelineAuthoringContext } from '@/lib/timeline/authoring/TimelineAuthoringContext'
import type { KeyCollisionPolicy } from '@/lib/timeline/authoring/keyframeBatch'
import { copyDopeTime, keysInDopeTimeRange, prepareDopeSheetEdit, type DopeSheetEdit, type DopeTimeClipboard, type DopeTimeRange } from '@/lib/dope-sheet/timeOperations'

export type DopeSheetMode = 'keys' | 'time' | 'ranges'
export type KeyClipboard = ReturnType<typeof useKeyframeClipboard>

/** Keep view-local timing selections and clipboard separate from authored keys and playback work area.
 *  Both scene and private clip surfaces dispatch through their own existing editor/Undo owner. */
export function useDopeSheetAuthoring({ editor, timeline, targets, selectedKeys, onSelect, playheadMs, playing,
  collisionPolicy, context, clipboardRef, sharedKeys }: {
  editor: EditorStateReturn; timeline: Timeline; targets: readonly string[]
  selectedKeys: ReadonlySet<string>; onSelect(next: Set<string>): void
  playheadMs: number; playing: boolean; collisionPolicy: KeyCollisionPolicy; context?: TimelineAuthoringContext
  clipboardRef?: MutableRefObject<DopeTimeClipboard | null>; sharedKeys?: KeyClipboard
}) {
  const [frames, setFrames] = useState(true)
  const [mode, setMode] = useState<DopeSheetMode>('keys')
  const [range, setRange] = useState<DopeTimeRange>({ startMs: 0, endMs: Math.min(1000, timeline.durationMs) })
  const [channels, setChannels] = useState<Set<string>>(() => new Set())
  const [error, setError] = useState('')
  const [, refreshClipboard] = useState(0)
  const localClipboard = useRef<DopeTimeClipboard | null>(null)
  const timeClipboard = clipboardRef ?? localClipboard
  const [timeCopied, setTimeCopied] = useState(() => !!timeClipboard.current)
  const visible = useMemo(() => new Set(targets), [targets])
  const selectedChannels = useMemo(() => new Set(Array.from(channels).filter(target => visible.has(target))), [channels, visible])
  const scope = selectedChannels.size ? selectedChannels : visible
  const tracks = useMemo(() => timeline.tracks.filter(track => scope.has(track.target)), [timeline.tracks, scope])
  const targetIds = tracks.map(track => track.target)
  const visibleKeys = new Set(tracks.flatMap(track => track.keyframes.filter(key => selectedKeys.has(key.id)).map(key => key.id)))
  const localKeys = useKeyframeClipboard({ scene: editor.scene, selectedKfIds: new Set(visibleKeys), selectedTimelineId: timeline.id,
    currentTimeMs: playheadMs, dispatchCommand: editor.dispatchCommand, collisionPolicy, context, onError: setError })
  const keyClipboard = sharedKeys ?? localKeys
  useEffect(() => {
    setChannels(new Set())
    setRange({ startMs: 0, endMs: Math.min(1000, timeline.durationMs) })
    setError('')
  }, [timeline.id, timeline.durationMs])

  const locked = playing || editor.isTransactionActive()
  const attempt = (operation: () => void) => {
    setError('')
    try { operation() } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const execute = (edit: DopeSheetEdit, nextTargets = targetIds) => {
    if (locked) return false
    const before = editor.getCommittedScene()
    const result = prepareDopeSheetEdit(before, timeline.id, nextTargets, edit, { collisionPolicy, context })
    if (!result) return false
    editor.dispatchCommand(result.command)
    if (editor.getCommittedScene() === before) return false
    if ('keys' in edit || edit.kind === 'add-key' || edit.kind === 'paste-time') onSelect(new Set(result.selected))
    return true
  }
  const copy = () => {
    if (!visibleKeys.size) return
    keyClipboard.copySelected(visibleKeys)
    refreshClipboard(version => version + 1)
  }
  const paste = () => {
    if (locked) return
    const ids = keyClipboard.pasteAtPlayhead(new Set(targetIds))
    if (ids.size > 0) onSelect(ids)
  }
  const remove = () => { if (visibleKeys.size) execute({ kind: 'delete-keys', keys: visibleKeys }) }
  const cut = () => {
    if (!locked && visibleKeys.size && execute({ kind: 'delete-keys', keys: visibleKeys })) copy()
  }
  const copyTime = (cutBlock = false) => attempt(() => {
    if (locked) return
    const captured = copyDopeTime(timeline, tracks, range)
    if (cutBlock) execute({ kind: 'delete-time', range })
    timeClipboard.current = captured
    setTimeCopied(true)
  })
  const pasteTime = (relative: boolean, atPlayhead: boolean) => attempt(() => {
    if (!timeClipboard.current) return
    execute({ kind: 'paste-time', range: atPlayhead ? { startMs: playheadMs, endMs: playheadMs } : range,
      clipboard: timeClipboard.current, relative })
  })

  /** Focused Dope Sheets own key clipboard actions. Text fields and inactive panels retain their own behavior. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as Element
    if (event.defaultPrevented || event.nativeEvent.isComposing
      || target.closest?.('input,textarea,select,[contenteditable], [role="menu"], [role="dialog"]')) return
    const key = event.key.toLowerCase(), command = event.metaKey || event.ctrlKey
    if (event.altKey || event.shiftKey || command && !['a', 'c', 'x', 'v'].includes(key)
      || !command && !['delete', 'backspace'].includes(key)) return
    event.preventDefault(); event.stopPropagation()
    if (event.repeat || locked) return
    attempt(command ? key === 'c' ? copy : key === 'x' ? cut : key === 'v' ? paste
      : () => onSelect(new Set(tracks.flatMap(track => track.keyframes.map(key => key.id)))) : remove)
  }
  return {
    mode, setMode, frames, setFrames, range, setRange, selectedChannels, targets: targetIds, tracks, error, selectedCount: visibleKeys.size, locked,
    canPaste: keyClipboard.hasItems(), timeCopied, onKeyDown, copyTime, pasteTime,
    selectChannels(next: readonly string[], additive = false) {
      setChannels(previous => {
        if (!additive) return new Set(next)
        const nextChannels = new Set(previous), clear = next.every(target => nextChannels.has(target))
        for (const target of next) { if (clear) nextChannels.delete(target); else nextChannels.add(target) }
        return nextChannels
      })
    },
    selectTime(next: DopeTimeRange, nextTargets: readonly string[]) {
      setRange(next)
      if (nextTargets.length) setChannels(new Set(nextTargets))
    },
    selectInTime: () => onSelect(keysInDopeTimeRange(tracks, range)),
    editKeys(kind: 'move' | 'slide' | 'scale-keys' | 'align' | 'duplicate', amount: number, options?: { snapStepMs?: number; softMove?: { radiusMs: number; falloff: number } }) {
      attempt(() => { if (visibleKeys.size) execute({ kind, amount, keys: visibleKeys, pivotMs: playheadMs, ...options }) })
    },
    addKey: () => attempt(() => { execute({ kind: 'add-key', timeMs: playheadMs }) }),
    copy: () => attempt(copy), cut: () => attempt(cut), paste: () => attempt(paste), remove: () => attempt(remove),
    editTime(kind: 'insert-time' | 'insert-hold' | 'delete-time' | 'reverse-time' | 'scale-time', factor: number) {
      attempt(() => { execute(kind === 'scale-time' ? { kind, range, factor } : { kind, range }) })
    },
    editRange(kind: 'move-range' | 'position-range' | 'recouple-range', next = range, nextTargets = targetIds) {
      attempt(() => { execute(kind === 'recouple-range' ? { kind } : { kind, range: next }, nextTargets) })
    },
  }
}
