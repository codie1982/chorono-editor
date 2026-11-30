'use client'

import type { PointerEvent } from 'react'
import type { ProjectedScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'

/** A screen-space hit target for the selected camera's world-space aim point.
 * Pointer capture and source edits belong to the viewport transaction owner. */
export function ModelCameraTargetHandle({ point, onBegin, onNudge }: {
  point: ProjectedScenePoint; onBegin(event: PointerEvent<HTMLButtonElement>): void; onNudge(dx: number, dy: number): void
}) {
  return <button type="button" aria-label="Camera target" title="Camera target · drag or use arrow keys"
    className="absolute z-[6] grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab place-items-center rounded-full border border-amber-300 bg-slate-950/85 text-amber-200 shadow-md hover:bg-amber-950 active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
    style={{ left: point.x, top: point.y }} onPointerDown={onBegin} onKeyDown={event => {
      const step = event.shiftKey ? 16 : 4
      const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0
      const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0
      if (!dx && !dy) return
      event.preventDefault(); event.stopPropagation(); onNudge(dx, dy)
    }}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="8" cy="8" r="4" /><path d="M8 0v4m0 8v4M0 8h4m8 0h4" />
    </svg>
  </button>
}
