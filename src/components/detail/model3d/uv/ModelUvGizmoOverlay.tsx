'use client'

import { useMemo, useRef } from 'react'
import { ModelToolIcon } from '../ModelViewportTools'
import type { ModelVector } from '@/lib/model3d/content/types'
import { modelAxes, orientModelRotation, type ModelAxis } from '@/lib/model3d/inspection/modelTransformSpace'
import { moveScenePointInView, projectScenePoint, type ProjectedScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'
import type { ModelTransformTool } from '@/lib/model3d/inspection/transformSelection'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { uvGizmoViewportSpace } from '@/lib/model3d/uv/uvGizmoViewportSpace'
import type { UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import { uvGizmoPoint, uvGizmoSize, type UvProjectionFrame } from '@/lib/model3d/uv/uvProjectionFrame'

export interface UvGizmoControls {
  frame: UvProjectionFrame
  options: UvProjectionOptions
  ownerMatrix?: readonly number[]
  onFrame?(frame: UvProjectionFrame): void
}

const tools = [
  { id: 'move', label: 'Move', description: 'Move the projection in the viewport plane' },
  { id: 'rotate', label: 'Rotate', description: 'Rotate around a projection axis' },
  { id: 'scale', label: 'Scale', description: 'Change the projection dimensions' },
] as const
type CameraBounds = Pick<ProjectedScenePoint, 'x' | 'y'>

/** Match the U/V axes of the signed planar projector. Their signs do not
 * change the bounding rectangle dimensions. */
function planarAxes(options: Extract<UvProjectionOptions, {kind: 'planar'}>): readonly [ModelAxis, ModelAxis] {
  return options.axis === 'x' ? ['z', 'y'] : options.axis === 'y' ? ['x', 'z'] : ['x', 'y']
}

/** Use the same effective U/V footprint as the planar projector. The frame
 * helper handles the saved gizmo's origin and rotation in world metres. */
function visibleGizmoSize(frame: UvProjectionFrame, options: UvProjectionOptions): ModelVector {
  const size = uvGizmoSize(frame)
  if (options.kind !== 'planar') return size
  const [u, v] = planarAxes(options)
  if (frame.physicalSize) return { ...size, [u]: frame.physicalSize[0], [v]: frame.physicalSize[1] }
  if (!frame.aspect) return size
  const [width, height] = frame.aspect
  const base = Math.min(width, height)
  return { ...size, [u]: size[u] * width / base, [v]: size[v] * height / base }
}

/** Describe a planar, box or angular guide in projection metres. The first
 * edge of the angular guide marks the wrapped texture seam. */
function gizmoPaths(size: ModelVector, options: UvProjectionOptions): { points: readonly ModelVector[]; seam?: boolean }[] {
  const axis = 'axis' in options && options.axis !== 'auto' ? options.axis : 'z'
  const [a, b] = modelAxes.filter(component => component !== axis)
  const point = (u: number, v: number, depth = 0): ModelVector => ({ x: 0, y: 0, z: 0, [a]: u * size[a] / 2, [b]: v * size[b] / 2, [axis]: depth * size[axis] / 2 })
  const square = (depth = 0) => [point(-1, -1, depth), point(1, -1, depth), point(1, 1, depth), point(-1, 1, depth), point(-1, -1, depth)]
  if (options.kind === 'planar' || options.kind === 'face') return [{ points: square() }]
  if (options.kind === 'box') {
    const top = square(1), bottom = square(-1)
    return [{ points: top }, { points: bottom }, ...top.slice(0, 4).map((point, i) => ({ points: [point, bottom[i]] }))]
  }
  const ring = (sample: (cos: number, sin: number) => ModelVector) => ({
    points: Array.from({ length: 33 }, (_, i) => sample(Math.cos(i * Math.PI / 16), Math.sin(i * Math.PI / 16))),
  })
  const seam = axis === 'x' ? b : a
  const seamPoint = (depth: number, radial = 1) => seam === a ? point(radial, 0, depth) : point(0, -radial, depth)
  if (options.kind === 'cylinder') {
    return [
      ring((cos, sin) => point(cos, sin, -1)), ring((cos, sin) => point(cos, sin, 1)),
      { points: [seamPoint(-1), seamPoint(1)], seam: true },
      { points: [seamPoint(-1, 1), seamPoint(1, 1)] },
      { points: [point(0, -1, -1), point(0, -1, 1)] },
      { points: [point(0, 1, -1), point(0, 1, 1)] },
    ]
  }
  const meridian = Array.from({ length: 17 }, (_, i) => {
    const angle = i * Math.PI / 16
    return seamPoint(Math.cos(angle), Math.sin(angle))
  })
  return [
    ring((cos, sin) => point(cos, sin)), ring((cos, sin) => point(cos, 0, sin)),
    ring((cos, sin) => point(0, cos, sin)), { points: meridian, seam: true },
  ]
}

interface GizmoDrag {
  frame: UvProjectionFrame
  options: UvProjectionOptions
  owner: NonNullable<ReturnType<typeof uvGizmoViewportSpace>>
  center: ProjectedScenePoint
  tool: ModelTransformTool
  axis: ModelAxis
  direction: ModelVector
  endpoint: CameraBounds
  x: number
  y: number
}

/** Resolve one view-space gesture against its original frame. The renderer
 * and projection receive the same updated frame, independent of pointer rate. */
function dragFrame(drag: GizmoDrag, dx: number, dy: number): UvProjectionFrame {
  const { frame, options, owner, center, tool, axis, direction, endpoint } = drag
  if (tool === 'move') return { ...frame, origin: owner.toOwner(moveScenePointInView(owner.toWorld(frame.origin), center, dx, dy)) }
  const x = endpoint.x - center.x, y = endpoint.y - center.y
  const length = Math.hypot(x, y)
  const along = length < 1e-4 ? -dy : (dx * x + dy * y) / length
  if (tool === 'rotate') return { ...frame, rotation: orientModelRotation(frame.rotation, direction, along * .6) }
  const factor = Math.exp(Math.max(-16, Math.min(16, along / 100)))
  const scaled = (value: number) => Math.max(.001, Math.min(1e6, value * factor))
  if (options.kind === 'planar' && frame.physicalSize) {
    const [u] = planarAxes(options), [width, height] = frame.physicalSize
    return { ...frame, physicalSize: axis === u ? [scaled(width), height] : [width, scaled(height)] }
  }
  const dimensions = uvGizmoSize(frame), next = { ...dimensions, [axis]: scaled(dimensions[axis]) }
  return { ...frame, size: Math.max(next.x, next.y, next.z), dimensions: next }
}

/** Draw the authoritative projector in the active viewport and give pointer
 * and keyboard handles one set of frame updates. Escape restores a drag's
 * starting frame. Closing a projection preview remains the draft's job. */
export function ModelUvGizmoOverlay({ gizmo, camera, width, height, clipNear, clipFar, tool, onToolChange }: {
  gizmo: UvGizmoControls; camera: ModelViewCamera; width: number; height: number; clipNear: number; clipFar: number
  tool: ModelTransformTool; onToolChange(tool: ModelTransformTool): void
}) {
  const drag = useRef<GizmoDrag>()
  const { frame, options, onFrame, ownerMatrix } = gizmo
  const owner = useMemo(() => uvGizmoViewportSpace(ownerMatrix), [ownerMatrix])
  if (!owner) return null
  const screen = (point: ModelVector) => projectScenePoint(owner.toWorld(uvGizmoPoint(frame, point)), camera, width, height, clipNear, clipFar)
  const center = screen({ x: 0, y: 0, z: 0 })
  if (!center) return null
  const size = visibleGizmoSize(frame, options)
  const handles = tool === 'move' ? ['z'] as const
    : tool === 'scale' && options.kind === 'planar' ? planarAxes(options) : modelAxes
  return <>
    <svg aria-label="UV projection gizmo" className="pointer-events-none absolute inset-0" width={width} height={height}>
      {gizmoPaths(size, options).flatMap(({ points, seam }, index) => {
        const projected = points.map(screen)
        return projected.slice(1).map((point, i) => {
          const start = projected[i]
          return point && start && <line key={`${index}:${i}`} x1={start.x} y1={start.y} x2={point.x} y2={point.y}
            stroke={seam ? '#86efac' : '#facc15'} strokeWidth={seam ? 2.5 : 1.5} strokeOpacity={seam ? 1 : .85} />
        })
      })}
    </svg>
    {onFrame && <>
      <div role="toolbar" aria-label="UV projection gizmo tools" className="absolute bottom-8 right-3 z-[6] flex gap-1 rounded border border-slate-600 bg-slate-900 p-1">
        {tools.map(({ id, label, description }) => <button key={id} type="button"
          aria-label={`${label} projection`} aria-pressed={id === tool} title={description} onClick={() => onToolChange(id)}
          className={`grid size-7 place-items-center rounded border text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 ${id === tool ? 'border-amber-300 bg-amber-950' : 'border-transparent bg-slate-800'}`}>
          <ModelToolIcon kind={id} />
        </button>)}
      </div>
      {handles.map(axis => {
        const point = { x: 0, y: 0, z: 0, [axis]: size[axis] / 2 }
        const tip = tool === 'move' ? center : screen(point)
        if (!tip) return null
        const endpoint = tool !== 'move' && Math.hypot(tip.x - center.x, tip.y - center.y) < 14
          ? { x: center.x + (axis === 'x' ? 20 : axis === 'y' ? -20 : 0), y: center.y + (axis === 'z' ? -20 : 0) } : tip
        const world = uvGizmoPoint(frame, point)
        const direction = { x: world.x - frame.origin.x, y: world.y - frame.origin.y, z: world.z - frame.origin.z }
        const label = `${tool === 'move' ? 'Move' : tool === 'rotate' ? 'Rotate' : 'Scale'} UV projection gizmo${tool === 'move' ? '' : ` ${axis.toUpperCase()}`}`
        const start = (x: number, y: number): GizmoDrag => ({ frame, options, owner, center, tool, axis, direction, endpoint, x, y })
        return <button key={axis} type="button" aria-label={label} title={label}
          className="absolute z-[6] grid size-5 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none place-items-center rounded border border-amber-300 bg-slate-900 text-[10px] text-amber-200 focus-visible:ring-2 focus-visible:ring-sky-300"
          style={{ left: endpoint.x, top: endpoint.y }}
          onPointerDown={event => {
            if (event.button !== 0) return
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = start(event.clientX, event.clientY)
          }} onPointerMove={event => {
            const active = drag.current
            if (active) onFrame(dragFrame(active, event.clientX - active.x, event.clientY - active.y))
          }} onPointerCancel={() => {
            if (drag.current) onFrame(drag.current.frame)
            drag.current = undefined
          }} onLostPointerCapture={() => { drag.current = undefined }}
          onKeyDown={event => {
            if (event.key === 'Escape' && drag.current) {
              event.preventDefault()
              event.stopPropagation()
              onFrame(drag.current.frame)
              drag.current = undefined
              return
            }
            const step = event.shiftKey ? 10 : 1
            const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
            const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
            if (dx || dy) {
              event.preventDefault()
              event.stopPropagation()
              onFrame(dragFrame(start(0, 0), dx, dy))
            }
          }}>{tool === 'move' ? '+' : axis.toUpperCase()}</button>
      })}
    </>}
  </>
}
