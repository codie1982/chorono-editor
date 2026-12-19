'use client'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeEditViewportHelperCmd, layerTangentContacts, type ViewportHelperEdit } from '@/lib/editor/guides/measurementCommands'
import { circleTangencies, helperPointCount, type HelperKind, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import { geometryHits, type GeometryKind } from '@/lib/snap/geometryTargets'
import { prepareSceneSnapContext } from '@/lib/snap/prepareSceneSnapContext'
import { boundaryMeasures } from '@/lib/geometry/guides/measurementGeometry'
import { useViewportCalibration } from './useViewportCalibration'
import { useHelperSelection } from './HelperSelection'
import { canvasPointerWorld } from '../interactions/canvasCoordinates'
import { PointerGestureSession } from '../interactions/PointerGestureSession'
import { defaultPhysicsHelperSettings, isAccelerationHelperKind } from '@/lib/geometry/guides/physicsHelper'

/** A placement belongs to the document which armed it. A completed helper
 * can be captured by another dock without opening the Viewport Helpers dock.
 * Optional eligibility prevents a request outliving its target controls. */
export interface HelperPlacementRequest {
  kind: HelperKind
  document: AbortSignal
  onPlaced?(helper: ViewportHelper): void
  /** Borrow pointer placement for an editor tool which owns its own command. */
  onCapture?(points: readonly Vec2[]): void
  instructions?: string
  canPlace?(): boolean
  ownerWindow?: Window | null
}

/** Text instructions shared by the dock and the viewport. */
export function helperPlacementInstructions(kind: HelperKind): string {
  if (kind === 'tangent') return 'Click an origin outside the selected curve.'
  if (kind === 'angle') return 'Click first ray, vertex, and second ray.'
  if (kind === 'triangle') return 'Click three different, non-collinear vertices.'
  if (kind === 'ellipse') return 'Drag from the center to set both radii.'
  if (kind === 'polygon') return 'Drag from the center to a vertex. Adjust sides in Properties.'
  if (kind === 'circle' || kind === 'radius' || kind === 'diameter') return 'Drag from the center or click the center and a rim point.'
  if (kind === 'box') return 'Drag the box or click two opposite corners.'
  if (kind === 'ground' || kind === 'collider') return 'Drag a collision box or click two opposite corners.'
  if (isAccelerationHelperKind(kind)) return 'Drag from the origin in the direction of acceleration, or click both points.'
  if (kind === 'distance' || kind === 'guideLine') return 'Drag the line or click both endpoints.'
  return 'Click a position.'
}

/** Keep placement and tangent candidates transient. Each finished annotation
 * is one source edit, so it persists and participates in Undo.
 * Borrows the host window only for Escape listeners; detaching or unmounting
 * removes those listeners and never owns or closes the native window. */
export function useViewportHelpers({ scene, document, getScene, dispatch, selected, matrix, blocked, ownerWindow, request, onRequestHandled, timeMs = 0 }: {
  timeMs?: number
  scene: ChronoScene; document: AbortSignal | undefined; getScene(): ChronoScene; dispatch?: (command: EditorCommand) => void;
  selected: Layer | null | undefined; matrix: Matrix2D | null | undefined; blocked: boolean; ownerWindow?: Window | null
  request?: HelperPlacementRequest; onRequestHandled?(request: HelperPlacementRequest): void
}) {
  const [kind, setKind] = useState<HelperKind>()
  const selection = useHelperSelection()
  const [draft, setDraft] = useState<Vec2[]>([])
  const [pointer, setPointer] = useState<Vec2>()
  const [candidates, setCandidates] = useState<Vec2[]>([])
  const [message, setMessage] = useState('')
  const [pointMode, setPointMode] = useState<GeometryKind|'free'>('free')
  const [tangentLine, setTangentLine] = useState(false)
  const [fraction, setFraction] = useState(.5)
  const gesture = useRef<PointerGestureSession | null>(null)
  const placement = useRef<HelperPlacementRequest>()
  const cancel = useCallback(() => {
    gesture.current?.dispose(); gesture.current = null
    placement.current = undefined
    setKind(undefined); setDraft([]); setPointer(undefined); setCandidates([]); setMessage('')
  }, [])
  const cancelPanelPlacement = useCallback(() => {
    if (!placement.current?.onPlaced && !placement.current?.onCapture) cancel()
  }, [cancel])
  const start = useCallback((next: HelperKind) => { cancel(); setKind(next) }, [cancel])
  useEffect(() => { cancel() }, [document, selected?.id, cancel])
  useEffect(() => { if (blocked) cancel() }, [blocked, cancel])
  useEffect(() => () => { gesture.current?.dispose(); gesture.current = null }, [])
  useEffect(() => {
    if (!request) return
    if (request.document === document && !request.document.aborted && !blocked && request.canPlace?.() !== false) {
      start(request.kind)
      placement.current = request
    }
    onRequestHandled?.(request)
  }, [request, document, blocked, start, onRequestHandled])
  useEffect(() => {
    if (placement.current?.canPlace?.() === false) cancel()
  })
  useEffect(() => {
    if (!kind) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      cancel()
    }
    const targets = new Set([window, ownerWindow, placement.current?.ownerWindow].filter((target): target is Window => !!target))
    targets.forEach(target => target.addEventListener('keydown', key, true))
    return () => targets.forEach(target => target.removeEventListener('keydown', key, true))
  }, [kind, cancel, ownerWindow, request])
  const calibration = useViewportCalibration(scene.editorGuides?.calibration)
  const helpers = selection?.helpers ?? scene.editorGuides?.helpers ?? []
  const physicsHelperIds = scene.physics?.world?.helperIds
  const helperUsage = useMemo(() => {
    const particles = new Set<string>()
    for (const layer of scene.layers) {
      const source = layer.particleEmitter?.simulation
      source?.colliders.forEach(binding => { if (binding.enabled && binding.sourceKind === 'helper') particles.add(binding.objectId) })
      for (const node of Object.values(source?.asset.parameters ?? {})) if (node.helperId) particles.add(node.helperId)
    }
    return { physics: new Set(physicsHelperIds), particles }
  }, [physicsHelperIds, scene.layers])
  const save = (operation: ViewportHelperEdit) => {
    if (blocked || !dispatch || document?.aborted) return false
    const live = getScene()
    try {
      dispatch(makeEditViewportHelperCmd(live, operation))
      setMessage('')
      return true
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); return false }
  }
  const finish = (kind: HelperKind, points: Vec2[]) => {
    if (placement.current?.canPlace?.() === false) { cancel(); return }
    if (kind === 'triangle' && boundaryMeasures(points,true).area === null) {
      setMessage('Choose a third point away from the base.'); return
    }
    if ((kind === 'ellipse' || kind === 'box') && (points[0].x === points[1].x || points[0].y === points[1].y)) {
      setMessage('Choose a nonzero width and height.'); return
    }
    if (['circle','guideLine','polygon'].includes(kind) && points[0].x === points[1].x && points[0].y === points[1].y) {
      setMessage('Choose a second position away from the first point.')
      return
    }
    const request = placement.current
    if (request?.onCapture) {
      if (request.document !== document || document.aborted || blocked) { cancel(); return }
      try { request.onCapture(points); cancel() }
      catch (error) { setMessage(error instanceof Error ? error.message : String(error)) }
      return
    }
    const physics = defaultPhysicsHelperSettings(kind)
    const helper: ViewportHelper = { id: 'helper_' + crypto.randomUUID(), kind, points, ...(physics ? { physics } : {}) }
    if (save({ kind: 'add', helper })) {
      const complete = placement.current?.onPlaced
      cancel()
      if (!complete) selection?.select(helper.id)
      complete?.(helper)
    }
  }
  const mode = kind==='point' && !placement.current?.onCapture && !placement.current?.onPlaced ? pointMode : 'free'
  const tangent = kind === 'tangent' || mode === 'tangent'
  const choose = (point: Vec2) => {
    if (!kind || blocked) return
    if (tangent && draft.length === 0) {
      const ring = selection?.selected.find(row=>!row.hidden && ['circle','radius','diameter'].includes(row.kind))
      if (!ring && (!selected || !matrix || Math.abs(matrix.determinant()) < 1e-9)) {
        setMessage('Select a circle, spline or path before placing a tangent.')
        return
      }
      const found = ring ? circleTangencies(ring.points[0],Math.hypot(ring.points[1].x-ring.points[0].x,
        ring.points[1].y-ring.points[0].y), point) : layerTangentContacts(selected!, matrix!, point)
      if (!found.length) { setMessage('No tangent contact found. Choose another origin outside the curve.'); return }
      setDraft([point])
      setCandidates(found)
      setMessage('Choose one highlighted tangent contact.')
      return
    }
    if (tangent) return
    if (mode!=='free') {
      const geometry = prepareSceneSnapContext(scene,timeMs,undefined,[],undefined,false,false,[mode]).geometry
      if (geometry) {
        const [hit]=geometryHits({...geometry, origin:point, fraction},point,Infinity)
        if (hit) { finish('point',[hit.point]); return }
      }
      setMessage('No matching target. Choose another point mode or visible curve.')
      return
    }
    const points = [...draft, point]
    if (points.length === helperPointCount[kind]) finish(kind, points)
    else setDraft(points)
  }

  /** Two-position tools accept a single drag or a click followed by another
   * click. Pointer capture owns terminal events while the SVG only previews. */
  const begin = (event: PointerEvent<HTMLCanvasElement>, snap: (point: Vec2, origin?: Vec2) => Vec2) => {
    const canvas = event.currentTarget, window = canvas.ownerDocument.defaultView
    if (!kind || blocked || gesture.current || !window) return
    event.preventDefault(); event.stopPropagation()
    const position = canvasPointerWorld(canvas, event.clientX, event.clientY)
    const first = mode==='free' ? snap(position, draft[0]) : position
    const read = (x: number, y: number) => snap(canvasPointerWorld(canvas, x, y), first)
    if (helperPointCount[kind] !== 2 || kind === 'tangent' || draft.length) { choose(first); return }
    const { clientX, clientY } = event
    const dragged = (x: number, y: number) => Math.hypot(x - clientX, y - clientY) >= 4
    setDraft([first]); setPointer(first)
    gesture.current = new PointerGestureSession({
      eventTarget: window,
      move: sample => setPointer(read(sample.clientX, sample.clientY)),
      up: sample => {
        gesture.current = null
        if (dragged(sample.clientX, sample.clientY)) finish(kind, [first, read(sample.clientX, sample.clientY)])
      },
      cancel,
    }, { currentTarget: canvas, pointerId: event.pointerId, pointerType: event.pointerType })
  }
  const hover = (point?: Vec2) => { if (!gesture.current && kind && !tangent && mode==='free') setPointer(point) }
  const contact = (point:Vec2) => tangentLine || kind==='tangent' ? finish('tangent',[draft[0],point]) : finish('point',[point])
  return { kind, start, cancel, cancelPanelPlacement, begin, hover, finish, contact,
    pointMode, tangentLine, setTangentLine, fraction, setFraction,
    setPointMode: (value:typeof pointMode)=>{setPointMode(value);setDraft([]);setPointer(undefined);setCandidates([]);setMessage('')},
    instructions: placement.current?.instructions ?? (tangent ? 'Select a circle or path first, then click an external origin.' :
      mode!=='free' ? 'Click near the intended construction target.' : undefined),
    draft, pointer, candidates, helpers, calibration, message, blocked, layers: scene.layers, helperUsage, selection,
    update: ({ id, kind: _kind, link: _link, ...patch }: ViewportHelper) => save({ kind: 'update', id, patch }),
    remove: (id: string) => save({ kind: 'remove', id }),
  }
}

export type ViewportHelperController = ReturnType<typeof useViewportHelpers>
