'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Vector3 } from 'three'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { constructionPoint, type ConstructionPlane, type ConstructionView } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { snapIncrement } from '@/lib/snap/snapIncrement'
import type { ModelVector } from '@/lib/model3d/content/types'

/** Draw a straight span on the selected scene construction plane. This owner
 * only samples the pointer and returns a world-metre delta to Array's preview.
 * Cancel, source/scope changes and unmount discard the gesture without editing. */
export function useModelLineClone(data: ConstructionView['data'], scope: string) {
  const [plane, setPlane] = useState<ConstructionPlane>()
  const [guide, setGuide] = useState<{ x1: number; y1: number; x2: number; y2: number }>()
  const [error, setError] = useState<string>()
  const receiver = useRef<(span: ModelVector) => void>()
  const session = useRef<PointerGestureSession | null>(null)
  const clear = useCallback(() => {
    receiver.current = undefined
    setPlane(undefined)
    setGuide(undefined)
  }, [])
  const cancel = useCallback(() => {
    session.current?.cancel('escape')
    clear()
    setError(undefined)
  }, [clear])
  useEffect(() => cancel, [data, scope, cancel])

  /** Arm the next left drag, keeping numeric inputs usable until it starts. */
  const arm = (next: ConstructionPlane, onSpan: (span: ModelVector) => void) => {
    cancel()
    receiver.current = onSpan
    setPlane(next)
  }

  /** Borrow the canvas capture only for the pressed drag. Invalid rays or a
   * zero span preserve the previous numeric settings and show a diagnostic. */
  const begin = (event: ReactPointerEvent<HTMLCanvasElement>, view: ConstructionView, gridStep: number): boolean => {
    if (!plane || event.button !== 0) return false
    if (session.current) return true
    event.preventDefault()
    const bounds = event.currentTarget.getBoundingClientRect()
    const sample = (point: Pick<PointerGestureSample, 'clientX' | 'clientY'>) => {
      const result = constructionPoint(view, plane, point.clientX - bounds.left, point.clientY - bounds.top)
      return result && gridStep > 0 ? {
        x: snapIncrement(result.x, gridStep), y: snapIncrement(result.y, gridStep), z: snapIncrement(result.z, gridStep),
      } : result
    }
    const origin = sample(event)
    if (!origin) { setError('The view ray misses the work plane. Change the view or choose a different plane.'); return true }
    setError(undefined)
    const x1 = event.clientX - bounds.left, y1 = event.clientY - bounds.top
    const show = (p: Pick<PointerGestureSample, 'clientX' | 'clientY'>) =>
      setGuide({ x1, y1, x2: p.clientX - bounds.left, y2: p.clientY - bounds.top })
    show(event)
    session.current = new PointerGestureSession({
      eventTarget: event.currentTarget.ownerDocument.defaultView ?? window, move: show,
      up: point => {
        session.current = null
        const end = sample(point), apply = receiver.current
        clear()
        if (!end) { setError('The end of the line misses the work plane.'); return }
        if (Math.hypot(point.clientX - bounds.left - x1, point.clientY - bounds.top - y1) < 3) return
        const matrix = modelScenePlacementMatrix(view.data)
        const span = new Vector3(end.x, end.y, end.z).applyMatrix4(matrix).sub(new Vector3(origin.x, origin.y, origin.z).applyMatrix4(matrix))
        if (span.lengthSq() <= 1e-12) { setError('Draw a line with two distinct points.'); return }
        apply?.({ x: span.x, y: span.y, z: span.z })
      },
      cancel: () => { session.current = null; clear() },
      error: failure => setError(String(failure)),
      diagnostics: { owner: 'model3d.lineClone' },
    }, { pointerId: event.pointerId, currentTarget: event.currentTarget })
    return true
  }

  return { armed: plane !== undefined, guide, error, arm, begin, cancel }
}
