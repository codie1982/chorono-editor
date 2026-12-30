'use client'

import type { PointerEvent } from 'react'
import type { ProjectedScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'

/** Pick a selected camera/light's body or aim point on screen.
 * Pointer capture and source edits belong to the viewport transaction owner. */
export function ModelSceneAimHandle({ kind, point, active, dragEnabled, onSelect, onBegin, onNudge, body }: {
  kind: 'camera' | 'light' | 'point'; body: boolean; active: boolean; dragEnabled: boolean
  point: ProjectedScenePoint
  onSelect(): void; onBegin(event: PointerEvent<HTMLButtonElement>): void; onNudge(dx: number, dy: number): void
}) {
  const label = body ? `Move ${kind} in view` : kind === 'camera' ? 'Camera target' : 'Light target'
  return <button type="button" aria-label={label} aria-pressed={active}
    title={dragEnabled ? `${label} · drag or use arrow keys` : `Select ${kind} body`}
    className={`absolute z-[6] grid -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab place-items-center rounded-full border bg-slate-950/85 shadow-md active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 ${active ? 'ring-2 ring-white' : ''} ${body ? 'h-5 w-5 border-sky-300 text-sky-200 hover:bg-sky-950' : 'h-7 w-7 border-amber-300 text-amber-200 hover:bg-amber-950'}`}
    style={{ left: point.x, top: point.y }} onPointerDown={onBegin} onClick={event => { if (!event.detail) onSelect() }} onKeyDown={event => {
      const step = event.shiftKey ? 16 : 4
      const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0
      const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0
      if (!dragEnabled || !dx && !dy) return
      event.preventDefault(); event.stopPropagation(); onNudge(dx, dy)
    }}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      {body ? <path d="M8 3v10M3 8h10M6 5l2-2 2 2M6 11l2 2 2-2M5 6L3 8l2 2m6-4 2 2-2 2" />
        : <><circle cx="8" cy="8" r="4" /><path d="M8 0v4m0 8v4M0 8h4m8 0h4" /></>}
    </svg>
  </button>
}
