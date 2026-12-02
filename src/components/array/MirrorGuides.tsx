'use client'
import { useEffect, useRef } from 'react'
import type { ArrayAuthoringController } from './useArrayAuthoring'
import type { MirrorAxis } from '@/lib/array/ArrayForestTypes'
import { PointerGestureSession } from '@/components/canvas/interactions/PointerGestureSession'

/** Mirror axes are composition-space guides. Dragging only updates the shared
 * pinned preview. Escape / pointer cancellation restores the starting origin. */
export function MirrorGuides({ authoring, zoom }: { authoring: ArrayAuthoringController; zoom: number }) {
  const gesture = useRef<PointerGestureSession | null>(null)
  useEffect(() => () => gesture.current?.dispose(), [])
  const change = (axis: MirrorAxis, index: number, dx: number, dy: number) =>
    authoring.updateMirror(index, { x: axis.movement === 'y' ? axis.x : axis.x + dx,
      y: axis.movement === 'x' ? axis.y : axis.y + dy })
  return <>{authoring.mirrorAxes.map((axis, index) => <g key={index}
    transform={`translate(${axis.x * zoom} ${axis.y * zoom})`}>
    <path d={axis.axis === 'x' ? 'M0,-20000V20000' : 'M-20000,0H20000'} stroke="#fde047" strokeOpacity={0.65} strokeDasharray="5 4" />
    <circle r={11} fill="#292524" stroke="#fde047" strokeWidth={2} role="button" tabIndex={0}
      aria-label={`Mirror origin ${index + 1}`} className="pointer-events-auto cursor-move touch-none"
      onKeyDown={event => {
        const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
        const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
        if (!dx && !dy) return
        event.preventDefault(); event.stopPropagation()
        const step = event.shiftKey ? 10 : 1
        change(axis, index, dx * step, dy * step)
      }}
      onPointerDown={event => {
        if (event.button !== 0 || gesture.current) return
        event.preventDefault(); event.stopPropagation()
        const { clientX, clientY } = event
        const move = (sample: { clientX: number; clientY: number }) =>
          change(axis, index, (sample.clientX - clientX) / zoom, (sample.clientY - clientY) / zoom)
        gesture.current = new PointerGestureSession({ eventTarget: window, move,
          up(sample) { move(sample); gesture.current = null },
          cancel() { authoring.updateMirror(index, axis); gesture.current = null },
        }, { currentTarget: event.currentTarget, pointerId: event.pointerId, pointerType: event.pointerType })
      }} />
    <text x={-3} y={4} fill="#fef3c7" fontSize={11}>{index + 1}</text>
  </g>)}</>
}
