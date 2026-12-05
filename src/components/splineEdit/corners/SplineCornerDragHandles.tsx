'use client'

import type { PointerEvent } from 'react'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'

export interface CornerDragHandle { id: string; point: Vec2; direction: Vec2 }

const handleOffset = 20
const help = 'Drag to fillet. Hold Cmd/Ctrl when starting to chamfer.'

/** Editor-only viewport controls with a fixed CSS-pixel offset and hit area
 * independent of composition zoom. Inspector commands also support keyboard. */
export function SplineCornerDragHandles({ handles, zoom, start }: {
  handles: readonly CornerDragHandle[]; zoom: number
  start(handle: CornerDragHandle, event: PointerEvent<HTMLButtonElement>): void
}) {
  return handles.map(handle => <button key={handle.id} type="button" tabIndex={-1}
    aria-label="Spline corner handle" title={help} data-spline-corner-handle={handle.id}
    className="absolute z-40 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab items-center justify-center active:cursor-grabbing"
    style={{ left: handle.point.x * zoom + handle.direction.x * handleOffset, top: handle.point.y * zoom + handle.direction.y * handleOffset }}
    onPointerDown={event => start(handle, event)}>
    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border border-orange-700 bg-orange-100 shadow-sm" />
  </button>)
}
