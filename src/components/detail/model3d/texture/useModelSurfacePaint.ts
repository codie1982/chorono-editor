'use client'

import { usePanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { ModelTextureSurfaceTarget } from '@/lib/model3d/inspection/types'
import { MAX_TEXTURE_STROKE_POINTS, type SurfaceTextureStroke, type TextureBrush,
  type TextureStrokePoint } from '@/lib/model3d/texture/textureLayerSource'
import { textureScreenBounds, type ScreenBounds, type TextureSurfaceFrame } from '@/lib/model3d/texture/textureSurfaceProjection'
import { textureSurfaceWorker } from '@/lib/model3d/texture/TextureSurfaceWorkerClient'
import { modelTexturePressure } from './modelTexturePointer'

export interface ModelSurfacePaint {
  readonly id: string
  readonly basis: object
  readonly target: ModelTextureSurfaceTarget
  readonly brush: TextureBrush
  readonly tiles: readonly number[]
  commit(stroke: SurfaceTextureStroke): void
}

/** Own a screen-space gesture and at most one detached projection job.
 * Releases listeners, capture and Worker on a camera, source or pane change.
 * Source is written only after a complete result for the captured owner. */
export function useModelSurfacePaint(paint: ModelSurfacePaint | undefined, width: number, height: number,
  camera: object, capture: (target: ModelTextureSurfaceTarget, w: number, h: number, bounds: ScreenBounds) => TextureSurfaceFrame | undefined) {
  const ownerWindow = usePanelOwnerDocument()?.defaultView
  const [trace, setTrace] = useState<readonly TextureStrokePoint[]>([])
  const [status, setStatus] = useState('')
  const gesture = useRef<PointerGestureSession>()
  const running = useRef<AbortController>()
  const cancel = () => {
    gesture.current?.dispose()
    gesture.current = undefined
    running.current?.abort()
    running.current = undefined
  }
  useLayoutEffect(() => {
    setTrace([])
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !running.current) return
      event.preventDefault(); cancel(); setTrace([]); setStatus('')
    }
    ownerWindow?.addEventListener('keydown', escape, true)
    return () => { ownerWindow?.removeEventListener('keydown', escape, true); cancel() }
  }, [paint?.id, paint?.basis, camera, width, height, ownerWindow])

  useLayoutEffect(() => setStatus(''), [paint?.id, camera, width, height])

  /** Return true when this pointer belongs to the brush rather than selection.
   * Sample the current configured camera once, at release. */
  const begin = (event: PointerEvent<HTMLCanvasElement>): boolean => {
    if (!paint || event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || !event.isPrimary) return false
    if (running.current || gesture.current) return true
    const rect = event.currentTarget.getBoundingClientRect()
    const frameWidth = Math.round(width), frameHeight = Math.round(height)
    if (!rect.width || !rect.height || !frameWidth || !frameHeight) return true
    const points: TextureStrokePoint[] = []
    const append = (sample: PointerGestureSample, release = false) => {
      const previous = points.at(-1)
      const x = Math.max(0, Math.min(frameWidth, (sample.clientX - rect.left) / rect.width * frameWidth))
      const y = Math.max(0, Math.min(frameHeight, (sample.clientY - rect.top) / rect.height * frameHeight))
      const pressure = modelTexturePressure(sample, previous?.[2], release)
      if (previous && previous[0] === x && previous[1] === y && previous[2] === pressure) return
      if (points.length === MAX_TEXTURE_STROKE_POINTS) throw new Error('Surface stroke has too many samples. Use a shorter stroke.')
      points.push([x, y, pressure])
      setTrace(points.slice())
    }
    const clear = () => { gesture.current = undefined; setTrace([]) }
    const report = (failure: unknown) => setStatus(failure instanceof Error ? failure.message : String(failure))
    const resolve = () => {
      const radius = paint.brush.diameter / 2
      const [l, t, r, b] = textureScreenBounds(points)
      const bounds = [Math.max(0, l - radius), Math.max(0, t - radius), Math.min(frameWidth, r + radius), Math.min(frameHeight, b + radius)] as const
      const frame = capture(paint.target, frameWidth, frameHeight, bounds)
      clear()
      if (!frame) { setStatus('The selected paint assignment is unavailable.'); return }
      const job = new AbortController()
      running.current = job
      setStatus('Projecting brush…')
      void textureSurfaceWorker.execute({ frame, brush: paint.brush, points, tiles: paint.tiles }, job.signal).then(result => {
        if (job.signal.aborted || running.current !== job) return
        running.current = undefined
        setStatus(result.outsideTiles ? 'Part of the brush area is outside the available UV tiles.'
          : result.stroke ? '' : 'Brush the visible faces of the selected material assignment.')
        if (result.stroke) paint.commit(result.stroke)
      }).catch(failure => {
        if (job.signal.aborted || running.current !== job) return
        running.current = undefined
        report(failure)
      })
    }
    setStatus('')
    append(event)
    gesture.current = new PointerGestureSession({
      eventTarget: event.currentTarget.ownerDocument.defaultView ?? window, move: append,
      up: sample => { append(sample, true); resolve() },
      cancel: clear, error: report, diagnostics: { owner: 'model3d.surface-paint' },
    }, { currentTarget: event.currentTarget, pointerId: event.pointerId, pointerType: event.pointerType, button: event.button })
    return true
  }
  return { begin, trace, status }
}
