'use client'

import { useRef } from 'react'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import type { ModelVector } from '@/lib/model3d/content/types'
import { moveScenePointInView, projectScenePoint, type ProjectedScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'
import { uvGizmoAxisTips, type UvProjectionFrame } from '@/lib/model3d/uv/uvProjectionFrame'

export interface UvGizmoControls {
  frame: UvProjectionFrame
  onOrigin?(origin: ModelVector): void
}

/** Draw the projection frame in world space. Its handle moves only the
 * unsettled projection inputs using the shared camera-plane drag conversion. */
export function ModelUvGizmoOverlay({ gizmo, camera, width, height, clipNear, clipFar }: {
  gizmo: UvGizmoControls; camera: ModelViewCamera; width: number; height: number; clipNear: number; clipFar: number
}) {
  const drag = useRef<{ origin: ModelVector; screen: ProjectedScenePoint; x: number; y: number }>()
  const { frame, onOrigin } = gizmo
  const screen = (point: ModelVector) => projectScenePoint(point, camera, width, height, clipNear, clipFar)
  const center = screen(frame.origin)
  if (!center) return null
  return <>
    <svg aria-label="UV projection gizmo" className="pointer-events-none absolute inset-0" width={width} height={height}>
      {uvGizmoAxisTips(frame).map((point, index) => {
        const tip = screen(point), color = ['#fb7185', '#86efac', '#7dd3fc'][index]
        return tip && <g key={index}>
          <line x1={center.x} y1={center.y} x2={tip.x} y2={tip.y} stroke={color} strokeWidth="2" />
          <text x={tip.x + 4} y={tip.y - 4} fill={color} fontSize="12">{'XYZ'[index]}</text>
        </g>
      })}
    </svg>
    {onOrigin && <button type="button" aria-label="Move UV projection gizmo" title="Move UV projection gizmo"
      className="absolute z-[6] h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-full border-2 border-amber-200 bg-slate-900 focus-visible:ring-2 focus-visible:ring-blue-400"
      style={{ left: center.x, top: center.y }}
      onPointerDown={event => {
        if (event.button !== 0) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { origin: frame.origin, screen: center, x: event.clientX, y: event.clientY }
      }} onPointerMove={event => {
        const start = drag.current
        if (start) onOrigin(moveScenePointInView(start.origin, start.screen, event.clientX - start.x, event.clientY - start.y))
      }} onLostPointerCapture={() => { drag.current = undefined }} onKeyDown={event => {
        const step = event.shiftKey ? 10 : 1
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        if (dx || dy) {
          event.preventDefault()
          onOrigin(moveScenePointInView(frame.origin, center, dx, dy))
        }
      }} />}
  </>
}
