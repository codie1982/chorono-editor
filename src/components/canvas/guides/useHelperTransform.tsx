'use client'
import { useEffect, useRef, type PointerEvent } from 'react'
import type { TransformSpace } from '@/lib/canvas/math/transformAxes'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import { helperFrame, helperMove, helperSupports, transformHelper, type HelperAxis, type HelperPivotMode, type HelperOperation } from '@/lib/geometry/guides/helperTransform'
import { translateHelper } from '@/lib/editor/guides/helperSelectionCommands'
import { dragHelperHandle, type HelperHandle } from '@/lib/geometry/guides/helperHandles'
import { MoveAxisGizmo, ScaleAxisGizmo } from '../overlays/AxisGizmos'
import { PointerGestureSession, type PointerGestureSample } from '../interactions/PointerGestureSession'
import type { ViewportHelperController } from './useViewportHelpers'

export interface HelperInteraction {
  mode: string
  space: TransformSpace
  pivotMode: HelperPivotMode
  snap(point: Vec2, excluded: ReadonlySet<string>, origin: Vec2): Vec2
  angle(value: number): number
  scale(value: number): number
}

/** Own one gesture until native up or cancellation. No scene writes occur
 * during preview. A 4 CSS-pixel copy threshold prevents click-only duplicates.
 * Replacing the source, mode or selection invalidates the captured frame. */
export function useHelperTransform(tool: ViewportHelperController, zoom: number, interaction?: HelperInteraction) {
  const active = useRef<PointerGestureSession>()
  const state = tool.selection
  const operation: HelperOperation = interaction?.mode === 'rotate' || interaction?.mode === 'scale' ? interaction.mode : 'move'
  const blocked = !state || state.disabled || tool.blocked || !!tool.kind || !interaction
  const key = state?.selected.map(row => row.id).join(':')
  useEffect(() => () => { active.current?.cancel('blur'); active.current = undefined },
    [state?.original, key, blocked, interaction?.mode, interaction?.space, interaction?.pivotMode, zoom])
  if (!interaction || !state || blocked) return {}
  const rows = state.selected.filter(row => helperSupports(row, operation))
  const start = (event: PointerEvent, op: HelperOperation, axis: HelperAxis, targets = rows, handle?: HelperHandle) => {
    if (event.button !== 0 || !targets.length || active.current) return
    event.preventDefault(); event.stopPropagation()
    const owner = event.currentTarget.ownerDocument.defaultView
    if (!owner) return
    const ids = new Set(targets.map(row => row.id))
    const duplicate = !handle && op === 'move' && (event.metaKey || event.ctrlKey)
    const frame = helperFrame(targets, interaction.space, interaction.pivotMode)
    const startX = event.clientX, startY = event.clientY
    const copyIds = targets.map(row => 'preview-' + row.id)
    const cancel = () => { active.current = undefined; state.preview() }
    const sample = (pointer: PointerGestureSample, commit: boolean) => {
      const x = pointer.clientX - startX, y = pointer.clientY - startY
      if (Math.hypot(x, y) < (duplicate ? 4 : 1)) {
        state.preview()
        if (duplicate && commit && targets.length === 1) state.select(targets[0].id, true)
        return
      }
      if (handle) {
        const raw = { x: handle.point.x + x / zoom, y: handle.point.y + y / zoom }
        const point = handle.id === 'force' ? raw : interaction.snap(raw, ids, targets[0].points[handle.id === '0' ? 1 : 0])
        const edited = dragHelperHandle(targets[0], handle, point, pointer.shiftKey, zoom)
        if (commit && edited !== targets[0]) state.apply({ kind: 'transform', rows: [edited] }, ids)
        else state.preview(commit ? undefined : [edited])
        return
      }
      if (op === 'move') {
        const offset = helperMove(frame, axis, pointer.shiftKey, { x: x / zoom, y: y / zoom },
          point => interaction.snap(point, ids, frame.pivot))
        const moved = targets.map(row => translateHelper(row, offset))
        if (commit) state.apply(duplicate ? { kind: 'copy', offset } : { kind: 'transform', rows: moved }, ids)
        else state.preview(duplicate ? moved.map((row, i) => ({ ...row, id: copyIds[i] })) : moved)
        return
      }
      const delta = frame.axes.invert().applyToVector({ x, y })
      const value = op === 'scale' ? Math.max(.001, interaction.scale(1 +
        (axis === 'y' ? delta.y : axis === 'x' ? delta.x : (delta.x + delta.y) / 2) / 60)) :
        interaction.angle(Math.atan2(y, x + 40) * 180 / Math.PI)
      const moved = targets.map(row => transformHelper(row, frame, interaction.pivotMode === 'individual', op, value, axis))
      if (commit) state.apply({ kind: 'transform', rows: moved }, ids)
      else state.preview(moved)
    }
    active.current = new PointerGestureSession({ eventTarget: owner,
      move: pointer => sample(pointer, false), up: pointer => { active.current = undefined; sample(pointer, true) }, cancel }, event)
  }
  const drag = (event: PointerEvent, helper: ViewportHelper) => {
    if ((!event.metaKey && !event.ctrlKey && (event.shiftKey || !state.ids.has(helper.id))) || !helperSupports(helper, 'move')) return false
    const targets = state.ids.has(helper.id) ? state.selected.filter(row => helperSupports(row, 'move')) : [helper]
    start(event, 'move', null, targets)
    return true
  }
  const resize = (event: PointerEvent, helper: ViewportHelper, handle: HelperHandle) =>
    start(event, 'move', null, [helper], handle.move ? undefined : handle)
  if (!rows.length || interaction.mode === 'select' || interaction.mode !== operation) return { drag, resize }
  const { pivot, axes } = helperFrame(rows, interaction.space, interaction.pivotMode)
  const x = pivot.x * zoom, y = pivot.y * zoom
  const gizmo = operation === 'move' ?
    <MoveAxisGizmo x={x} y={y} axisFrame={axes} onAxisPointerDown={axis => event => start(event, 'move', axis)}
      controlForAxis={axis => ({ 'aria-label': 'Move helpers ' + (axis?.toUpperCase() ?? 'freely') })} /> :
    operation === 'scale' ? <ScaleAxisGizmo x={x} y={y} axisFrame={axes}
      onAxisPointerDown={axis => event => start(event, 'scale', axis === 'both' ? null : axis)}
      controlForAxis={axis => ({ 'aria-label': 'Scale helpers ' + axis })} /> :
      <button type="button" aria-label="Rotate helpers" title="Drag to rotate" onPointerDown={e => start(e, 'rotate', null)}
        className="absolute z-[49] size-6 touch-none cursor-grab rounded-full border-2 border-white bg-blue-700 text-white"
        style={{ left: x + 28, top: y - 12 }}>↻</button>
  return { drag, gizmo, resize }
}
