'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { ModelVector } from '@/lib/model3d/content/types'
import { projectScenePoint, scenePointGizmo } from '@/lib/model3d/inspection/sceneTargetProjection'
import type { ModelGizmo, ModelViewCamera } from '@/lib/model3d/inspection/types'
import type { ModelAxis } from '@/lib/model3d/inspection/transformSelection'
import { modelMovePlaneDelta, modelMovePlanes, type ModelMovePlane } from '@/lib/model3d/inspection/modelMovePlane'
import { ModelTransformOverlay } from '../ModelTransformOverlay'
import { gizmoAxisDelta } from '../ModelViewportEditSession'

export interface ModelBoneHandle {
  id: string
  boneId: string
  name: string
  point: ModelVector
  kind: 'root' | 'joint' | 'tip'
}

export interface ModelBoneViewportControls {
  scope: string
  handles: readonly ModelBoneHandle[]
  segments: readonly { id: string; head: ModelVector; tail: ModelVector }[]
  activeId?: string
  drawing: boolean
  editingRest: boolean
  linking: boolean
  move: boolean
  blocked: boolean
  trail: readonly ModelVector[]
  place(x: number, y: number, camera: ModelViewCamera, width: number, height: number, near: number, far: number): void
  select(id: string): void
  setMove(enabled?: boolean): void
  finish(): void
  cancel(): void
  linkTarget(target: import('@/lib/model3d/inspection/types').ModelSelection): void
  beginMove(id: string): { show(point: ModelVector): void; finish(point: ModelVector): void; cancel(): void } | undefined
}

const handleLabel = { root: 'root', joint: 'joint', tip: 'tip' }

/** Project visible world-space joints through the same camera as the mesh.
 * The supplied operation owns the source snapshot, preview and single commit.
 * Secondary panes borrow the drawing without offering source-edit handles. */
export function ModelBoneAuthoringOverlay({ controls, camera, width, height, near, far, interactive }: {
  controls: ModelBoneViewportControls; camera: ModelViewCamera
  width: number; height: number; near: number; far: number; interactive: boolean
}) {
  const gesture = useRef<PointerGestureSession>()
  const [hovered, setHovered] = useState<ModelAxis | null>(null)
  const [dragged, setDragged] = useState<ModelAxis | null>(null)
  useEffect(() => () => gesture.current?.cancel('blur'), [])
  const project = (p: ModelVector) => projectScenePoint(p, camera, width, height, near, far)
  const active = controls.handles.find(handle => handle.id === controls.activeId)
  const projection = active && project(active.point)
  const gizmo = projection && scenePointGizmo(projection, camera, width, height)
  const canEdit = interactive && !controls.drawing && !controls.linking && !controls.blocked

  /** Keep a captured drag relative to its starting position and projection. */
  const begin = (event: PointerEvent<Element>, point: (dx: number, dy: number) => ModelVector, axis: ModelAxis | null) => {
    if (!active || !canEdit || gesture.current || event.button !== 0) return
    const operation = controls.beginMove(active.id), owner = event.currentTarget.ownerDocument.defaultView
    if (!operation || !owner) return
    event.preventDefault()
    event.stopPropagation()
    const { clientX, clientY } = event
    const sample = (value: PointerGestureSample) => point(value.clientX - clientX, value.clientY - clientY)
    const clear = () => { gesture.current = undefined; setDragged(null) }
    gesture.current = new PointerGestureSession({ eventTarget: owner,
      move: value => operation.show(sample(value)),
      up: value => { operation.finish(sample(value)); clear() },
      cancel: () => { operation.cancel(); clear() },
      diagnostics: { owner: 'model3d.bone-move' },
    }, event)
    setDragged(axis)
  }

  const onAxis = (axis: ModelAxis, axisGizmo: ModelGizmo, event: PointerEvent<Element>) => {
    if (!active) return
    begin(event, (dx, dy) => ({ ...active.point, [axis]: active.point[axis] + gizmoAxisDelta('move', axis, axisGizmo, dx, dy) }), axis)
  }
  const onPlane = (plane: ModelMovePlane, event: PointerEvent<Element>) => {
    if (!active || !gizmo) return
    begin(event, (dx, dy) => {
      const delta = modelMovePlaneDelta(gizmo, plane, dx, dy)
      const [a, b] = modelMovePlanes[plane]
      return { ...active.point, [a]: active.point[a] + delta[0], [b]: active.point[b] + delta[1] }
    }, null)
  }
  const edges = [...controls.segments.map(({ head, tail }) => [head, tail]),
    ...controls.trail.slice(1).map((point, i) => [controls.trail[i], point])]
  return <>
    <svg className="pointer-events-none absolute inset-0 z-[4] h-full w-full" aria-hidden="true" viewBox={`0 0 ${width} ${height}`}>
      {edges.map(([head, tail], index) => {
        const a = project(head), b = project(tail)
        if (!a || !b) return null
        const segment = controls.segments[index]
        const line = { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
        return <g key={segment?.id ?? `trail-${index}`}>
          <line {...line} stroke={segment ? '#7dd3fc' : '#fbbf24'} strokeWidth="2.5" />
          {canEdit && segment && <line {...line} stroke="transparent" strokeWidth="13"
            className="cursor-pointer" style={{ pointerEvents: 'stroke' }}
            onClick={() => controls.select(`${segment.id}:head`)} />}
        </g>
      })}
    </svg>
    {controls.handles.map(handle => {
      const point = project(handle.point)
      if (!point) return null
      const selected = handle.id === controls.activeId
      const className = `absolute z-[5] grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-200 ${canEdit ? 'cursor-pointer' : 'pointer-events-none'}`
      const shape = <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill={selected ? '#fbbf24' : '#7dd3fc'} stroke="#0c192a" strokeWidth="1.6">
        {handle.kind === 'root' ? <rect x="3" y="3" width="10" height="10" rx="1" />
          : handle.kind === 'tip' ? <path d="M8 2l6 11H2Z" /> : <circle cx="8" cy="8" r="5" />}
      </svg>
      const style = { left: point.x, top: point.y }
      return canEdit ? <button key={handle.id} type="button" className={className} style={style}
        aria-label={`Select ${handle.name} ${handleLabel[handle.kind]}`} aria-pressed={selected}
        onClick={() => controls.select(handle.id)}>{shape}</button>
        : <span key={handle.id} aria-hidden="true" className={className} style={style}>{shape}</span>
    })}
    {canEdit && controls.move && active && gizmo && <div className="pointer-events-none absolute inset-0 z-[6]">
      <ModelTransformOverlay target="bone joint" gizmo={gizmo} camera={camera} tool="move" uniformScale={false}
        canTransform width={width} height={height} hoveredAxis={hovered} activeAxis={dragged} onHover={setHovered}
        onBegin={onAxis} onBeginPlane={onPlane} onNudge={(axis, event) => {
          const direction = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0
          if (!direction) return
          const operation = controls.beginMove(active.id)
          if (!operation) return
          event.preventDefault(); event.stopPropagation()
          operation.finish({ ...active.point, [axis]: active.point[axis] + direction * (event.shiftKey ? .1 : .01) })
        }} />
    </div>}
  </>
}
