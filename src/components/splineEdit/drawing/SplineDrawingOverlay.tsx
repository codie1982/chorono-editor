import { useLayoutEffect, useRef } from 'react'
import { drawSplineDraft } from '@/lib/render/paint/drawSplineDraft'
import type { SplineDrawPreview } from './SplineDrawPreview'

type PaintOptions = Parameters<typeof drawSplineDraft>[2]

/** Own one transparent editor-only staging canvas. Composition coordinates
 * follow viewport zoom. Its raster backing is reused and limited to 4 Mi
 * pixels; anchors and tangents are crisp SVG overlays at any zoom. */
export function SplineDrawingOverlay({ preview, width, height, ...paint }: PaintOptions & {
  preview: SplineDrawPreview; width: number; height: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { zoom } = paint
  useLayoutEffect(() => {
    const surface = canvas.current
    if (!surface) return
    const ratio = Math.min(window.devicePixelRatio * zoom, 2048 / Math.max(width, height))
    const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio))
    if (surface.width !== w) surface.width = w
    if (surface.height !== h) surface.height = h
    const context = surface.getContext('2d')
    if (!context) return
    context.resetTransform()
    context.clearRect(0, 0, w, h)
    context.scale(w / width, h / height)
    drawSplineDraft(context, preview.path, paint)
  })
  const size = { width: width * zoom, height: height * zoom }
  return <div className="pointer-events-none absolute left-0 top-0" style={size} aria-hidden="true" data-spline-draw-preview>
    <canvas ref={canvas} className="absolute inset-0 h-full w-full" data-spline-draw-paint />
    {preview.points && <svg className="absolute inset-0 overflow-visible" width={size.width} height={size.height}>
      {preview.points.map((point, index) => <g key={index}>
        {[point.in, point.out].flatMap((handle, side) => handle ? [
          <line key={side + '-line'} x1={point.x * zoom} y1={point.y * zoom} x2={handle.x * zoom} y2={handle.y * zoom}
            stroke="#2563EB" strokeWidth={1.5} data-spline-draw-tangent />,
          <circle key={side + '-handle'} cx={handle.x * zoom} cy={handle.y * zoom} r={3} fill="#FFFFFF" stroke="#2563EB" strokeWidth={1.5} />,
        ] : [])}
        <rect x={point.x * zoom - 3} y={point.y * zoom - 3} width={6} height={6}
          fill={index === preview.points!.length - 1 ? '#2563EB' : '#FFFFFF'} stroke="#1E3A8A" strokeWidth={1.5} data-spline-draw-point />
      </g>)}
    </svg>}
  </div>
}
