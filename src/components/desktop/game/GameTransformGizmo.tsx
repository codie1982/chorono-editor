'use client'

import { useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react'
import { MoveAxisGizmo, ScaleAxisGizmo, type AxisGizmoControl } from '@/components/canvas/overlays/AxisGizmos'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import {
  gameTransformAxisFrame, gameTransformDragRequest,
  type GameSceneSnap, type GameSceneTransformFrame, type GameTransformDraftRequest, type GameTransformHandle,
} from './gameSceneTransformInput'
import styles from './gameTransformGizmo.module.css'

export interface GameTransformOverlay {
  request: GameTransformDraftRequest
  snap: GameSceneSnap
  frame: GameSceneTransformFrame
  pivotPreview?: Vec2
  canStart: boolean
  onStart(): void
  onPreview(request: GameTransformDraftRequest): void
  onCommit(request: GameTransformDraftRequest): void
  onCancel(): void
  onShowOptions(): void
}

interface CapturedTransform {
  readonly id: number
  readonly element: HTMLElement
  readonly handle: GameTransformHandle
  readonly origin: Vec2
  readonly start: Vec2
}

const names = { move: 'Move', rotate: 'Rotate', scale: 'Scale', pivot: 'Pivot' }

/** Capture a single transform gesture and resolve it in the canvas's starting
 * projection. The workspace owns the draft and source command. Escape,
 * cancellation, lost capture, geometry changes and unmount discard the drag.
 */
export function GameTransformGizmo({ overlay, worldToFrame }: { overlay: GameTransformOverlay; worldToFrame: Matrix2D }) {
  const root = useRef<HTMLDivElement>(null)
  const captured = useRef<CapturedTransform>()
  const latest = useRef(overlay)
  latest.current = overlay
  const { request: { kind, space }, frame, snap, pivotPreview } = overlay
  const axes = useMemo(() => worldToFrame.multiply(gameTransformAxisFrame(space, frame)), [space, frame, worldToFrame])
  const pivot = worldToFrame.applyToPoint(pivotPreview ?? frame.pivotWorld)
  const pose = frame.world.decompose()

  useLayoutEffect(() => {
    const owner = root.current?.ownerDocument
    /** Release first so a lost-capture notification cannot terminate a newer gesture. */
    const cancel = () => {
      const gesture = captured.current
      if (!gesture) return
      captured.current = undefined
      if (gesture.element.hasPointerCapture(gesture.id)) gesture.element.releasePointerCapture(gesture.id)
      latest.current.onCancel()
    }
    /** Consume Escape only while this gizmo owns a pointer. */
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !captured.current) return
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    owner?.addEventListener('keydown', escape, true)
    owner?.defaultView?.addEventListener('blur', cancel)
    return () => {
      owner?.removeEventListener('keydown', escape, true)
      owner?.defaultView?.removeEventListener('blur', cancel)
      cancel()
    }
  }, [frame, kind, space, snap, worldToFrame])

  /** Capture the initiating button. Client coordinates stay unclipped during the drag. */
  const start = (handle: GameTransformHandle) => (event: PointerEvent) => {
    const stage = root.current?.parentElement
    if (!stage || !overlay.canStart || captured.current || event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    event.stopPropagation()
    const bounds = stage.getBoundingClientRect()
    const element = event.currentTarget as HTMLElement
    element.setPointerCapture(event.pointerId)
    captured.current = { id: event.pointerId, element, handle, origin: { x: bounds.x, y: bounds.y },
      start: { x: event.clientX - bounds.x, y: event.clientY - bounds.y } }
    overlay.onStart()
  }

  /** Update the temporary projection, or apply the final captured pointer on release. */
  const update = (event: PointerEvent<HTMLElement>, finish: boolean) => {
    const drag = captured.current
    if (!drag || drag.id !== event.pointerId) return
    event.stopPropagation()
    const next = gameTransformDragRequest({ kind, space, handle: drag.handle, snap, frame, start: drag.start, worldToScreen: worldToFrame },
      { x: event.clientX - drag.origin.x, y: event.clientY - drag.origin.y }, event.shiftKey)
    if (!finish) { overlay.onPreview(next); return }
    captured.current = undefined
    if (drag.element.hasPointerCapture(drag.id)) drag.element.releasePointerCapture(drag.id)
    overlay.onCommit(next)
  }

  /** Ignore capture notifications after the corresponding pointer has committed. */
  const cancelPointer = (event: PointerEvent<HTMLElement>) => {
    if (captured.current?.id !== event.pointerId) return
    event.stopPropagation()
    captured.current = undefined
    overlay.onCancel()
  }

  /** Keyboard activation opens the same numeric command path as the tool rail. */
  const controls = (handle: GameTransformHandle): AxisGizmoControl => ({
    'data-axis': handle,
    'aria-label': kind === 'rotate' ? 'Rotate handle' : `${names[kind]} ${handle === 'free' ? (kind === 'scale' ? 'uniform' : 'free') : handle.toUpperCase()} handle`,
    disabled: !overlay.canStart,
    onClick: event => { if (event.detail === 0) overlay.onShowOptions() },
    onPointerMove: event => update(event, false),
    onPointerUp: event => update(event, true),
    onPointerCancel: cancelPointer,
    onLostPointerCapture: cancelPointer,
  })

  return <div ref={root} className={styles.gizmo} role="group" aria-label={`${names[kind]} gizmo`}
    data-game-transform-gizmo={kind} data-world-to-frame={JSON.stringify(worldToFrame.toArray())}
    data-transform-roots={JSON.stringify(frame.rootIds)} data-transform-primary-root={frame.primaryRootId}
    data-world-x={frame.pivotWorld.x} data-world-y={frame.pivotWorld.y}
    data-world-rotation={pose.rotation} data-world-scale-x={pose.scaleX} data-world-scale-y={pose.scaleY}
    style={{ left: pivot.x, top: pivot.y }}>
    {kind === 'rotate' ? <>
      <span aria-hidden="true" className={styles.rotationRing} />
      <button type="button" className={styles.rotationHandle} title="Drag around the pivot. Shift snaps to 15°."
        {...controls('free')} onPointerDown={start('free')} />
    </> : kind === 'scale' ? <ScaleAxisGizmo x={0} y={0} axisFrame={axes}
      onAxisPointerDown={axis => start(axis === 'both' ? 'free' : axis)}
      controlForAxis={axis => controls(axis === 'both' ? 'free' : axis)} /> :
      <MoveAxisGizmo x={0} y={0} axisFrame={axes} pivot={kind === 'pivot'}
        onAxisPointerDown={axis => start(axis ?? 'free')} controlForAxis={axis => controls(axis ?? 'free')} />}
  </div>
}
