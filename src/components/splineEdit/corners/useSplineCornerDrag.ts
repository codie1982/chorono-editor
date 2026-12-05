'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { SplinePathData } from '@/lib/types/spline'
import type { PathDefinition } from '@/lib/geometry/PathCommand'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { OverrideMap } from '@/lib/evaluator'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { prepareSplineCornerEdit } from '@/lib/editor/spline/corners/cornerPlan'
import { ChamferWorkerClient } from '@/lib/spline/chamfer'
import { FilletWorkerClient } from '@/lib/spline/fillet'
import { splineCornerDragDirections } from '@/lib/spline/corners'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { SplineEditController } from '../useSplineEditSelection'
import type { CornerDragHandle } from './SplineCornerDragHandles'

type Plan = ReturnType<typeof prepareSplineCornerEdit>
type Result = Parameters<Plan['command']>[0] & { path: PathDefinition; markers: Vec2[] }
type Mode = 'Fillet' | 'Chamfer'
type Preview = { mode: Mode; result: Result }
interface Options {
  active: boolean; busy: boolean; layerId?: string; geometry?: SplinePathData
  controller: SplineEditController; editor: EditorStateReturn; scene: ChronoScene
  timeMs: number; overrides?: OverrideMap; zoom: number
  warning(message: string): void
}
interface Drag {
  pointer?: PointerGestureSession; desired: number; running: boolean; released: boolean
  solved?: { amount: number; result?: Result; error?: string }; cancel(): void
}
const chamfer = new ChamferWorkerClient(), fillet = new FilletWorkerClient()

/** Own one transient viewport corner edit. The native pointer supplies the
 * terminal sample; a bounded existing worker solves one amount at a time.
 * Live samples coalesce while busy. Release applies exactly that sample using
 * the existing topology command; cancellation/stale context discard all work. */
export function useSplineCornerDrag(options: Options) {
  const latest = useRef(options); latest.current = options
  const owner = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const handles = useMemo(() => options.active && !options.busy && options.geometry ? splineCornerDragDirections(options.geometry) : [],
    [options.active, options.busy, options.geometry])
  const document = options.editor.getDocumentSignal()
  const cancel = useCallback(() => owner.current?.cancel(), [])
  useEffect(() => cancel, [cancel, options.active, options.busy, options.layerId, options.scene, options.timeMs, options.zoom, document])

  /** Capture mode and normalized bisector on primary down; inward drag distance
   * is projected onto that axis and converted from CSS to composition pixels. */
  const start = (handle: CornerDragHandle, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault(); event.stopPropagation()
    const context = latest.current
    if (!context.active || context.busy || owner.current || context.editor.isTransactionActive() || !context.layerId) return
    const mode: Mode = event.metaKey || event.ctrlKey ? 'Chamfer' : 'Fillet'
    const { editor, timeMs, overrides, layerId, zoom } = context
    const source = editor.getScene(), document = editor.getDocumentSignal()
    const startX = event.clientX, startY = event.clientY
    const abort = new AbortController()
    let plan: Plan
    try { plan = prepareSplineCornerEdit(source, layerId, [handle.id], timeMs, overrides, mode) }
    catch (error) { context.warning(error instanceof Error ? error.message : String(error)); return }
    const drag: Drag = { desired: 0, running: false, released: false, cancel: close }
    owner.current = drag
    document.addEventListener('abort', close, { once: true })

    /** Release native capture, worker work and the editor-only preview once. */
    function close() {
      if (owner.current !== drag) return
      owner.current = null
      document.removeEventListener('abort', close)
      drag.pointer?.dispose()
      abort.abort()
      setPreview(null)
    }
    /** Borrow the same source, document and frame until the worker completes. */
    function stillCurrent() {
      const current = latest.current
      return owner.current === drag && !document.aborted && editor.getDocumentSignal() === document
        && current.active && !current.busy && current.layerId === layerId && current.timeMs === timeMs && current.zoom === zoom
        && editor.getScene() === source && !editor.isTransactionActive()
    }
    /** Advance the coalescing queue or commit the exact terminal result. */
    function solveLatest() {
      if (!stillCurrent()) { close(); return }
      const amount = drag.desired
      if (!amount) { if (drag.released) close(); return }
      if (drag.solved?.amount === amount) {
        const { result, error } = drag.solved
        if (!drag.released) {
          if (result) setPreview(previous => previous?.result === result ? previous : { mode, result })
          return
        }
        close()
        if (!result) { context.warning(error || 'This corner could not be edited.'); return }
        try {
          const edit = plan.command(result)
          editor.dispatchCommand(edit.command)
          latest.current.controller.focusResult({ layerId, mode: 'point', ids: edit.ids })
        } catch (failure) { context.warning(failure instanceof Error ? failure.message : String(failure)) }
        return
      }
      if (drag.running) return
      drag.running = true
      const work = mode === 'Chamfer' ? chamfer.execute({ ...plan.request, distancePx: amount }, abort.signal)
        : fillet.execute({ ...plan.request, radiusPx: amount }, abort.signal)
      void work.then(result => {
        drag.running = false
        if (!stillCurrent()) { close(); return }
        drag.solved = { amount, result }
        if (drag.desired > 0) setPreview({ mode, result })
        solveLatest()
      }, failure => {
        drag.running = false
        if (!stillCurrent()) { close(); return }
        drag.solved = { amount, error: failure instanceof Error ? failure.message : String(failure) }
        if (drag.desired === amount) setPreview(null)
        solveLatest()
      })
    }
    /** A click or less than two CSS pixels inward leaves source untouched. */
    function sample(pointer: PointerGestureSample) {
      const travel = (pointer.clientX - startX) * handle.direction.x + (pointer.clientY - startY) * handle.direction.y
      drag.desired = travel < 2 ? 0 : Math.max(.1, Math.round(travel / zoom * 2) / 2)
      if (!drag.desired) setPreview(null)
      solveLatest()
    }
    drag.pointer = new PointerGestureSession({ eventTarget: window, move: sample,
      up: pointer => { drag.released = true; sample(pointer) }, cancel: close,
      diagnostics: { owner: 'spline-corner-drag', details: { mode } },
    }, event)
  }
  return { handles, preview, start, cancel, isActive: () => !!owner.current }
}
