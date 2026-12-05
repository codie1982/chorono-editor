'use client'
import { useId, type KeyboardEvent, type PointerEvent } from 'react'
import type { ModelGizmo, ModelViewCamera } from '@/lib/model3d/inspection/types'
import { cameraScreenAxes } from '@/lib/model3d/inspection/cameraNavigation'
import { modelMovePlanes, projectModelMovePlane, type ModelMovePlane } from '@/lib/model3d/inspection/modelMovePlane'
import type { ModelAxis, ModelTransformTool } from '@/lib/model3d/inspection/transformSelection'
import { modelSceneBasis } from '@/lib/model3d/inspection/modelTransformSpace'

const axes = ['x', 'y', 'z'] as const
const colors = { x: '#f87171', y: '#4ade80', z: '#60a5fa' } as const
const fallback = { x: { x: 1, y: 0 }, y: { x: 0, y: -1 }, z: { x: -1, y: .4 } }

/** Orthographic screen-space approximation of an axis rotation circle. This
 * guide follows yaw, pitch and roll but never enters the model renderer or
 * exported pixels. At a pole, an edge-on ring may collapse to a line; its
 * keyboard handle remains available. */
function ringPoints(axis: ModelAxis, camera: ModelViewCamera, gizmo: ModelGizmo) {
  const { right, up } = cameraScreenAxes(camera), frame = gizmo.worldAxes ?? modelSceneBasis
  const [a, b] = axis === 'x' ? [frame.y, frame.z] : axis === 'y' ? [frame.z, frame.x] : [frame.x, frame.y]
  const dot = (one: typeof a, two: typeof a) => one.x * two.x + one.y * two.y + one.z * two.z
  return Array.from({ length: 64 }, (_, i) => {
    const angle = i * Math.PI / 32, c = Math.cos(angle), s = Math.sin(angle)
    return { x: gizmo.origin.x + (dot(a, right) * c + dot(b, right) * s) * gizmo.screenRadius,
      y: gizmo.origin.y - (dot(a, up) * c + dot(b, up) * s) * gizmo.screenRadius }
  })
}

/** Visual and interactive transform guides. Move keeps the existing arrows;
 * Rotate draws three camera-oriented rings; Scale draws an outer frame and
 * three square axis handles. All pointer edits still use the caller's owned
 * transaction, and focusable buttons preserve keyboard nudges. */
export function ModelTransformOverlay({ gizmo, camera, tool, uniformScale, canTransform, width, height, hoveredAxis, activeAxis,
  onHover, onBegin, onNudge, onBeginPlane, cursor, target = 'object' }: {
  target?: 'object' | 'emitter' | 'camera target' | 'light target' | 'model assembly' | 'bone joint'
  gizmo: ModelGizmo; camera: ModelViewCamera; tool: ModelTransformTool | null; uniformScale: boolean; canTransform: boolean
  width: number; height: number; hoveredAxis: ModelAxis | null; activeAxis: ModelAxis | null
  cursor?: string
  onHover(axis: ModelAxis | null): void
  onBegin(axis: ModelAxis, projected: ModelGizmo, event: PointerEvent<Element>): void
  onBeginPlane?(plane: ModelMovePlane, event: PointerEvent<Element>): void
  onNudge(axis: ModelAxis, event: KeyboardEvent<HTMLButtonElement>): void
}) {
  const mode = tool ?? 'move', radius = gizmo.screenRadius, marker = useId()
  const handles = axes.map(axis => {
    const endpoint = gizmo.axes[axis], dx = endpoint.x - gizmo.origin.x, dy = endpoint.y - gizmo.origin.y
    const length = Math.hypot(dx, dy), unit = length > 8 ? { x: dx / length, y: dy / length } : fallback[axis]
    const distance = mode === 'move' ? 65 : mode === 'rotate' ? radius * .73 : radius * .82
    const depth = gizmo.transformSpace === 'view' && axis === 'z' && mode !== 'rotate'
    const point = depth ? gizmo.origin : { x: gizmo.origin.x + unit.x * distance, y: gizmo.origin.y + unit.y * distance }
    return { axis, point, projected: mode === 'move' || depth ? gizmo : { ...gizmo, axes: { ...gizmo.axes, [axis]: point } } }
  })
  const beginRing = (axis: ModelAxis, points: ReturnType<typeof ringPoints>, event: PointerEvent<SVGPathElement>) => {
    const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect()
    if (!rect) return
    const x = event.clientX - rect.left, y = event.clientY - rect.top
    let nearest = 0, distance = Infinity
    points.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < distance) { nearest = i; distance = d } })
    const a = points[(nearest + points.length - 1) % points.length], b = points[(nearest + 1) % points.length]
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
    const tangent = length > .001 ? { x: dx / length, y: dy / length } : fallback[axis]
    const projected = { ...gizmo, axes: { ...gizmo.axes, [axis]: { x: gizmo.origin.x + tangent.x * 65, y: gizmo.origin.y + tangent.y * 65 } } }
    onBegin(axis, projected, event)
  }
  return <div className="pointer-events-none absolute inset-0" aria-label={`Selected ${target} ${mode} axes`}>
    <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {mode === 'move' && <defs>{axes.map(axis => <marker key={axis} id={`${marker}-${axis}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0 L8 4 L0 8 Z" fill={colors[axis]} />
      </marker>)}</defs>}
      {mode !== 'move' && <circle cx={gizmo.origin.x} cy={gizmo.origin.y} r={radius + 8} fill="none" stroke="#e2e8f0" strokeWidth="1.5" opacity=".85" />}
      {mode === 'rotate' && axes.map(axis => {
        const highlighted = hoveredAxis === axis || activeAxis === axis, points = ringPoints(axis, camera, gizmo)
        const path = `${points.map((point, i) => `${i ? 'L' : 'M'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ')} Z`
        return <g key={axis}>
          <path d={path} fill="none" stroke={colors[axis]} strokeWidth={highlighted ? 4 : 2.5} opacity={highlighted ? 1 : .85} />
          {canTransform && <path d={path} fill="none" stroke="transparent" strokeWidth="16" className="pointer-events-auto cursor-grab active:cursor-grabbing"
            style={{ cursor }} onPointerEnter={() => onHover(axis)} onPointerLeave={() => onHover(null)} onPointerDown={event => beginRing(axis, points, event)} />}
        </g>
      })}
      {mode !== 'rotate' && handles.map(({ axis, point, projected }) => {
        const highlighted = hoveredAxis === axis || activeAxis === axis
        return <g key={axis}>
          <line x1={gizmo.origin.x} y1={gizmo.origin.y} x2={point.x} y2={point.y}
            stroke={colors[axis]} strokeWidth={highlighted ? 4.5 : 2.5} markerEnd={mode === 'move' ? `url(#${marker}-${axis})` : undefined} />
          {canTransform && <line x1={gizmo.origin.x} y1={gizmo.origin.y} x2={point.x} y2={point.y}
            stroke="transparent" strokeWidth="16" className="pointer-events-auto cursor-grab active:cursor-grabbing"
            style={{ cursor }} onPointerEnter={() => onHover(axis)} onPointerLeave={() => onHover(null)} onPointerDown={event => onBegin(axis, projected, event)} />}
        </g>
      })}
      <circle cx={gizmo.origin.x} cy={gizmo.origin.y} r={mode === 'scale' ? 7 : 4} fill="#f8fafc" stroke="#0b1220" strokeWidth="1.5" />
    </svg>
    {canTransform && tool === 'move' && onBeginPlane && (Object.keys(modelMovePlanes) as ModelMovePlane[]).map(plane => {
      const basis = projectModelMovePlane(gizmo, plane)
      if (!basis) return null
      const [a, b] = modelMovePlanes[plane]
      return <button key={plane} type="button" aria-label={`Move ${target === 'object' ? '' : target + ' '}${plane.toUpperCase()} plane`} title={`Move on ${plane.toUpperCase()} · drag or arrow keys`}
        style={{ left: gizmo.origin.x + (basis.first.x + basis.second.x) * .38, top: gizmo.origin.y + (basis.first.y + basis.second.y) * .38,
          borderColor: colors[plane === 'xy' ? 'z' : plane === 'xz' ? 'y' : 'x'], cursor }}
        className="pointer-events-auto absolute z-[1] grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-grab place-items-center rounded border bg-slate-950/80 text-[9px] font-semibold text-slate-100 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white active:cursor-grabbing"
        onPointerDown={event => onBeginPlane(plane, event)}
        onKeyDown={event => onNudge(event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? a : b, event)}>{plane.toUpperCase()}</button>
    })}
    {canTransform && tool && handles.map(({ axis, point, projected }) => <button key={axis} type="button"
      aria-label={`${tool === 'scale' && uniformScale ? `Uniform scale ${target === 'object' ? 'primitive' : target}` : `${tool} ${target === 'object' ? '' : `${target} `}${axis.toUpperCase()} axis`}`}
      title={`${tool === 'scale' && uniformScale ? 'Uniform scale' : `${tool} ${axis.toUpperCase()}`} · drag or arrow keys`}
      className={`pointer-events-auto absolute flex items-center justify-center border-2 bg-gray-950 text-[10px] font-bold text-white shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${tool === 'scale' ? 'h-6 w-6 rounded-sm' : tool === 'rotate' ? 'h-5 w-5 rounded-full' : 'h-8 w-8 rounded-full'} ${axis === 'x' ? 'border-red-400' : axis === 'y' ? 'border-green-400' : 'border-blue-400'} ${hoveredAxis === axis || activeAxis === axis ? 'ring-2 ring-white' : ''}`}
      style={{ left: point.x, top: point.y, transform: 'translate(-50%, -50%)', cursor }} onKeyDown={event => onNudge(axis, event)}
      onPointerEnter={() => onHover(axis)} onPointerLeave={() => onHover(null)} onFocus={() => onHover(axis)} onBlur={() => onHover(null)}
      onPointerDown={event => onBegin(axis, projected, event)}>{axis.toUpperCase()}</button>)}
  </div>
}
