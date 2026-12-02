'use client'
import { useCallback, useEffect, useState } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeEditViewportHelperCmd, layerTangentContacts, type ViewportHelperEdit } from '@/lib/editor/guides/measurementCommands'
import { defaultViewportCalibration, helperPointCount,
  type HelperKind, type ViewportCalibration, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'

/** Keep placement and tangent candidates transient. Each finished annotation
 * or unit setting is one source edit, so it persists and participates in Undo.
 * Borrows the host window only for Escape listeners; detaching or unmounting
 * removes those listeners and never owns or closes the native window. */
export function useViewportHelpers({ scene, document, getScene, dispatch, selected, matrix, blocked, ownerWindow }: {
  scene: ChronoScene; document: AbortSignal | undefined; getScene(): ChronoScene; dispatch?: (command: EditorCommand) => void;
  selected: Layer | null | undefined; matrix: Matrix2D | null | undefined; blocked: boolean; ownerWindow?: Window | null
}) {
  const [kind, setKind] = useState<HelperKind>()
  const [draft, setDraft] = useState<Vec2[]>([])
  const [candidates, setCandidates] = useState<Vec2[]>([])
  const [message, setMessage] = useState('')
  const cancel = useCallback(() => { setKind(undefined); setDraft([]); setCandidates([]); setMessage('') }, [])
  useEffect(() => { cancel() }, [document, selected?.id, cancel])
  useEffect(() => {
    if (!kind) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      cancel()
    }
    const targets = new Set([window, ownerWindow].filter((target): target is Window => !!target))
    targets.forEach(target => target.addEventListener('keydown', key, true))
    return () => targets.forEach(target => target.removeEventListener('keydown', key, true))
  }, [kind, cancel, ownerWindow])
  const calibration = scene.editorGuides?.calibration ?? defaultViewportCalibration
  const helpers = scene.editorGuides?.helpers ?? []
  const save = (operation: ViewportHelperEdit) => {
    if (blocked || !dispatch || document?.aborted) return false
    const live = getScene()
    try {
      dispatch(makeEditViewportHelperCmd(live, operation))
      setMessage('')
      return true
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); return false }
  }
  const finish = (kind: HelperKind, points: Vec2[]) => {
    if (save({ kind: 'add', helper: { id: 'helper_' + crypto.randomUUID(), kind, points } })) cancel()
  }
  const choose = (point: Vec2) => {
    if (!kind || blocked) return
    if (kind === 'tangent' && draft.length === 0) {
      if (!selected || !matrix || Math.abs(matrix.determinant()) < 1e-9) {
        setMessage('Select a circle, spline or path before placing a tangent.')
        return
      }
      const found = layerTangentContacts(selected, matrix, point)
      if (!found.length) { setMessage('No tangent contact found. Choose another origin outside the curve.'); return }
      setDraft([point])
      setCandidates(found)
      setMessage('Choose one highlighted tangent contact.')
      return
    }
    if (kind === 'tangent') return
    const points = [...draft, point]
    if (points.length === helperPointCount[kind]) finish(kind, points)
    else setDraft(points)
  }
  return { kind, start: (next: HelperKind) => { cancel(); setKind(next) }, cancel, choose, finish,
    draft, candidates, helpers, calibration, message, blocked,
    calibrate: (next: ViewportCalibration) => save({ kind: 'calibrate', calibration: next }),
    update: (helper: ViewportHelper) => save({ kind: 'update', id: helper.id, patch: { points: helper.points, locked: helper.locked, hidden: helper.hidden } }),
    remove: (id: string) => save({ kind: 'remove', id }),
  }
}

export type ViewportHelperController = ReturnType<typeof useViewportHelpers>
