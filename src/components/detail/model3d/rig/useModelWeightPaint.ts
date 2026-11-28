'use client'

import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { collectSkinFalloffs, paintNativeWeights, type NativeWeightBrush, type SkinScreenVertex } from '@/lib/model3d/modeling/organic/nativeWeightBrush'

export interface ModelWeightPaint {
  readonly objectId: string
  readonly boneId: string
  readonly source: NativeSkinSource
  readonly mesh: MeshSnapshot
  readonly brush: NativeWeightBrush
  begin(): ((source: NativeSkinSource) => void) | undefined
}

type Cursor = { x: number; y: number }

/** Borrow one pointer capture and preview its weight vectors in the overlay.
 * The domain adapter checks the scene revision at release. Scope, camera and
 * projection changes cancel ownership before a stroke can write to scene data. */
export function useModelWeightPaint(paint: ModelWeightPaint | undefined, vertices: readonly SkinScreenVertex[], width: number, height: number,
  camera: object, frame: object) {
  const gesture = useRef<PointerGestureSession>()
  const [preview, setPreview] = useState<NativeSkinSource>()
  const [cursor, setCursor] = useState<Cursor>()
  const [status, setStatus] = useState('')
  useLayoutEffect(() => {
    setPreview(undefined); setCursor(undefined); setStatus('')
    return () => { gesture.current?.dispose(); gesture.current = undefined }
  }, [paint?.objectId, paint?.boneId, paint?.source, paint?.brush, vertices, camera, frame, width, height])

  /** Convert the canvas event into the detached projection's CSS-pixel space. */
  const local = (sample: { clientX: number; clientY: number }, rect: DOMRect): Cursor => ({
    x: (sample.clientX - rect.left) * width / rect.width, y: (sample.clientY - rect.top) * height / rect.height,
  })

  /** Return true when a primary pointer belongs to Weight Paint. Modified
   * clicks and navigation gestures continue through the viewport's handler. */
  const begin = (event: PointerEvent<HTMLCanvasElement>): boolean => {
    if (!paint || event.button !== 0 || !event.isPrimary || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return false
    if (gesture.current) return true
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return true
    if (!vertices.length) { setStatus('Frame the selected mesh to paint visible vertices.'); return true }
    const commit = paint.begin()
    if (!commit) return true
    const falloffs = new Map<string, number>()
    let previous = local(event, rect), next = paint.source
    const append = (sample: Pick<PointerGestureSample, 'clientX' | 'clientY'>) => {
      const point = local(sample, rect)
      if (collectSkinFalloffs(vertices, falloffs, previous, point, paint.brush)) {
        next = paintNativeWeights(paint.source, paint.mesh, paint.boneId, paint.brush, falloffs)
        setPreview(next)
      }
      previous = point
      setCursor(point)
    }
    const clear = () => { gesture.current = undefined; setPreview(undefined) }
    const report = (failure: unknown) => setStatus(failure instanceof Error ? failure.message : String(failure))
    setStatus('')
    try { append(event) } catch (failure) { clear(); report(failure); return true }
    gesture.current = new PointerGestureSession({
      eventTarget: window, move: append, up: sample => {
        append(sample)
        clear()
        if (next !== paint.source) commit(next)
        else setStatus(falloffs.size ? 'Weights are unchanged.' : 'Brush over a visible vertex.')
      },
      cancel: clear, error: report, diagnostics: { owner: 'model3d.weight-paint' },
    }, { currentTarget: event.currentTarget, pointerId: event.pointerId, pointerType: event.pointerType, button: event.button })
    return true
  }
  return { begin, preview, cursor, status,
    hover: (event: PointerEvent<HTMLCanvasElement>) => {
      if (paint && !gesture.current) {
        const rect = event.currentTarget.getBoundingClientRect()
        if (rect.width && rect.height) setCursor(local(event, rect))
      }
    },
    leave: () => setCursor(undefined),
  }
}
