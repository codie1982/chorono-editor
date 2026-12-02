'use client'
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { GradientFill, Layer } from '@/lib/types'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import { computeMesh2DLocalBounds } from '@/lib/geometry/mesh2d'
import { computeSplineBounds } from '@/lib/spline/geometry/computeSplineBounds'
import { computePathBounds } from '@/lib/geometry/computePathBounds'
import { bezierPathToPathDefinition } from '@/lib/path/bezierToPathDefinition'
import { linearGradientAxis } from '@/lib/paint/linearGradientAxis'
import { addGradientStop, MAX_GRADIENT_STOPS } from '@/lib/paint/gradientStops'
import { useGradientPreview, useSetGradientPreview } from '@/components/paint/GradientPreview'
import { GradientStopsOverlay } from '@/components/paint/GradientStopsOverlay'

const turn = 2 * Math.PI

/** Display and edit a layer's fill through its local paint geometry. Linear
 * spans both ends, reflected and diamond use their positive ray, radial uses
 * its radius, and Angle uses one clockwise turn with separated seam handles.
 * Source changes commit on release. Preview paints borrow the authored layer. */
export function ViewportGradientGuide({ layer, gradient, matrix, zoom, canvas, onChange, onSelect, selectedStop }: {
  layer: Layer; gradient: GradientFill; matrix: Matrix2D; zoom: number; canvas: RefObject<HTMLCanvasElement>
  onChange(gradient: GradientFill): void
  onSelect(index: number | null): void
  selectedStop: number | null
}) {
  const live = useGradientPreview()
  const preview = live?.source === gradient ? live.value : undefined
  const setPreview = useSetGradientPreview()
  useEffect(() => () => setPreview(gradient, null), [gradient, setPreview])
  const [draftAngle, setDraftAngle] = useState<number | null>(null)
  const pointer = useRef<{ id: number; rotation: number; x: number; y: number } | null>(null)
  const box = layer.mesh2d ? computeMesh2DLocalBounds(layer.mesh2d.geometry)
    : layer.spline ? computeSplineBounds(layer.spline)
    : layer.path ? computePathBounds(bezierPathToPathDefinition(layer.path))
    : layer.size && { x: 0, y: 0, ...layer.size }
  if (!box || box.width <= 0 || box.height <= 0 || Math.abs(matrix.determinant()) <= 1e-9) return null

  const angle = draftAngle ?? preview?.angle ?? gradient.angle ?? 0
  const radial = gradient.type === 'radial'
  const circular = gradient.type === 'angle'
  const axis = linearGradientAxis(box, radial ? 0 : angle)
  const center = axis.center
  const radius = Math.min(box.width, box.height) / 2
  const a = angle * turn / 360
  const localStart = gradient.type === 'linear' ? axis.start : center
  const localEnd = radial ? { x: center.x + radius, y: center.y } : axis.end
  const dx = localEnd.x - localStart.x, dy = localEnd.y - localStart.y
  const inverse = matrix.invert()
  const localPoint = (x: number, y: number) => {
    const rect = canvas.current?.getBoundingClientRect()
    return rect ? inverse.applyToPoint({ x: (x - rect.left) / zoom, y: (y - rect.top) / zoom }) : center
  }
  const project = (point: { x: number; y: number }) => {
    const world = matrix.applyToPoint(point)
    return { x: world.x * zoom, y: world.y * zoom }
  }
  const circlePoint = (offset: number, r: number) => project({
    x: center.x + Math.cos(a + offset * turn) * r, y: center.y + Math.sin(a + offset * turn) * r,
  })
  const pointAt = (offset: number) => circular
    ? circlePoint(offset, radius * (offset === 0 ? 0.61 : offset === 1 ? 1.2 : 0.9))
    : project({ x: localStart.x + offset * dx, y: localStart.y + offset * dy })
  const clientOffset = (x: number, y: number) => {
    const point = localPoint(x, y)
    if (!circular) return ((point.x - localStart.x) * dx + (point.y - localStart.y) * dy) / (dx * dx + dy * dy)
    const t = (Math.atan2(point.y - center.y, point.x - center.x) - a) / turn
    return t - Math.floor(t)
  }
  const track = circular ? Array.from({ length: 49 }, (_, i) => circlePoint(i / 48, radius * 0.9)) : [pointAt(0), pointAt(1)]
  const points = track.map(point => point.x + ',' + point.y).join(' ')
  const terminal = circular ? circlePoint(0, radius * 1.2) : pointAt(1)
  const origin = project(center)
  const armX = terminal.x - origin.x, armY = terminal.y - origin.y
  const distance = Math.hypot(armX, armY) || 1
  // Keep the angle control beside its color stop. Extending the axis could
  // hide the control underneath the quick panel docked next to the shape.
  const side = armX * armY < 0 ? -1 : 1
  const orient = { x: terminal.x - side * armY * 18 / distance, y: terminal.y + side * armX * 18 / distance }
  const pointerRotation = (x: number, y: number) => {
    const point = localPoint(x, y)
    const dx = (point.x - center.x) / (circular ? 1 : box.width)
    const dy = (point.y - center.y) / (circular ? 1 : box.height)
    return Math.hypot(dx, dy) < 1e-6 ? null : Math.atan2(dy, dx) * 360 / turn
  }
  const angleAt = (event: PointerEvent<SVGCircleElement>) => {
    const start = pointer.current
    if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return null
    const rotation = pointerRotation(event.clientX, event.clientY)
    if (rotation === null) return null
    const next = Math.round((gradient.angle ?? 0) + rotation - start.rotation) % 360
    return (next + 360) % 360
  }
  const clearAngle = () => {
    if (!pointer.current) return
    pointer.current = null
    setDraftAngle(null)
    setPreview(gradient, null)
  }
  const canAdd = gradient.stops.length < MAX_GRADIENT_STOPS
  return <svg aria-label="Fill gradient guide" className="pointer-events-none absolute inset-0 z-[48] h-full w-full overflow-visible">
    <polyline points={points} fill="none" stroke="#0f172a" strokeWidth={4} />
    <polyline points={points} fill="none" stroke="white" strokeWidth={2} />
    {canAdd && <polyline data-testid="gradient-add-track" points={points} fill="none" stroke="transparent" strokeWidth={12}
      className="pointer-events-auto cursor-crosshair" onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation()
        onSelect(gradient.stops.length)
        onChange(addGradientStop(gradient, clientOffset(event.clientX, event.clientY)))
      }}><title>Click to add a color stop</title></polyline>}
    {!radial && <>
      <line x1={terminal.x} y1={terminal.y} x2={orient.x} y2={orient.y} stroke="#0f172a" strokeWidth={3} />
      <line x1={terminal.x} y1={terminal.y} x2={orient.x} y2={orient.y} stroke="#7dd3fc" />
      <circle cx={orient.x} cy={orient.y} r={7} fill="#38bdf8" stroke="#0f172a" strokeWidth={2}
        data-testid="gradient-angle-handle" className="pointer-events-auto cursor-grab touch-none"
        onPointerDown={event => {
          if (event.button !== 0) return
          const rotation = pointerRotation(event.clientX, event.clientY)
          if (rotation === null) return
          event.stopPropagation()
          event.preventDefault()
          pointer.current = { id: event.pointerId, rotation, x: event.clientX, y: event.clientY }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          const value = angleAt(event)
          if (value === null) return
          setDraftAngle(value)
          setPreview(gradient, { ...gradient, angle: value })
        }}
        onPointerUp={event => {
          const value = angleAt(event)
          clearAngle()
          if (value !== null && value !== (gradient.angle ?? 0)) onChange({ ...gradient, angle: value })
        }}
        onPointerCancel={clearAngle} onLostPointerCapture={clearAngle}>
        <title>Drag to set gradient angle</title>
      </circle>
    </>}
    <GradientStopsOverlay gradient={gradient} preview={preview} pointAt={pointAt} clientOffset={clientOffset} circular={circular}
      onSelect={onSelect} selectedStop={selectedStop} onChange={onChange} />
  </svg>
}
