'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession } from '@/components/canvas/interactions/PointerGestureSession'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import { MAX_UV_BRUSH_SAMPLES } from '@/lib/model3d/uv/unwrap/uvBrushStroke'
import type { useModelUvProjection } from './useModelUvProjection'
import { pointInUvAtlas } from './uvAtlasCoordinates'

type AtlasBrush = ReturnType<typeof useModelUvProjection>['brush']

/** Own the screen gesture only. Its path and hover ring are view-local. A
 * terminal sample submits one detached stroke under the same source and
 * settings snapshot. Lost scope or platform cancellation discards the path. */
export function useModelUvAtlasBrush(origin: UvPoint, resolution: UvPoint, brush?: AtlasBrush) {
  const gesture = useRef<PointerGestureSession>()
  const latest = useRef(brush)
  latest.current = brush
  const [hover, setHover] = useState<UvPoint>()
  const [stroke, setStroke] = useState<readonly UvPoint[]>([])
  useEffect(() => {
    setHover(undefined)
    setStroke([])
    return () => {
      gesture.current?.dispose()
      gesture.current = undefined
    }
  }, [brush?.snapshot, brush?.canDraw, origin[0], origin[1], resolution[0], resolution[1]])

  /** Capture a drag on the stable SVG and keep the source-space path. */
  const begin = (event: PointerEvent<SVGSVGElement>) => {
    if (!brush?.canDraw || gesture.current || event.button !== 0) return
    const svg = event.currentTarget, ctm = svg.getScreenCTM()
    if (!ctm) return
    const inverse = ctm.inverse()
    const initial = pointInUvAtlas(inverse, event.clientX, event.clientY)
    if (initial.some(value => value < 0 || value > 1)) return
    event.preventDefault()
    const snapshot = brush.snapshot, samples = [initial]
    let lastX = event.clientX, lastY = event.clientY
    setStroke(samples.slice())
    setHover(initial)
    /** Resample in client pixels to suppress duplicate native moves. Keep
     * the final coordinate even when the pointer hasn't moved one pixel. */
    const append = (x: number, y: number, final = false) => {
      if (samples.length > MAX_UV_BRUSH_SAMPLES || x === lastX && y === lastY) return
      if (!final && Math.hypot(x - lastX, y - lastY) < 1) return
      lastX = x; lastY = y
      samples.push(pointInUvAtlas(inverse, x, y))
    }
    gesture.current = new PointerGestureSession({
      eventTarget: window, diagnostics: { owner: 'uv-brush' },
      move: ({ clientX, clientY }) => {
        append(clientX, clientY)
        setStroke(samples.slice())
        setHover(pointInUvAtlas(inverse, clientX, clientY))
      },
      up: ({ clientX, clientY }) => {
        append(clientX, clientY, true)
        setStroke([])
        gesture.current = undefined
        const current = latest.current
        if (current?.canDraw && current.snapshot === snapshot)
          current.preview(samples.map(([u, v]) => [u + origin[0], v + origin[1]]), resolution)
      },
      cancel: () => { gesture.current = undefined; setStroke([]); setHover(undefined) },
    }, { pointerId: event.pointerId, button: event.button, pointerType: event.pointerType, currentTarget: svg })
  }

  /** Draw the hover ring until the atlas hands ownership to a native gesture. */
  const move = (event: PointerEvent<SVGSVGElement>) => {
    if (!brush?.canDraw || gesture.current) return
    const matrix = event.currentTarget.getScreenCTM()
    if (matrix) setHover(pointInUvAtlas(matrix.inverse(), event.clientX, event.clientY))
  }
  return { begin, move, leave: () => { if (!gesture.current) setHover(undefined) }, hover, stroke }
}
