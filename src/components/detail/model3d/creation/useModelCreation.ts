'use client'
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { DEFAULT_PRIMITIVE_RADIAL_SEGMENTS } from '@/lib/model3d/modeling/poly/primitiveSegments'
import type { ModelVector } from '@/lib/model3d/content/types'
import { Vector3 } from 'three'
import { makeModel3DCreationCommand } from '@/lib/editor/geometryAuthoring/Model3DCreationCommand'
import type { ModelClipEditor } from '../../ModelContentTimeline'

import type { Model3DResource } from '@/lib/model3d/types'
import type { ModelInspection, ModelResourceLookup, ModelSelection } from '@/lib/model3d/inspection/types'
import type { ChronoScene } from '@/lib/types'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { constructionFrame, constructionHeight, constructionPoint, rectangularCreationBase, type ConstructionPlane, type ConstructionView } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { commitCreation, creationDimensions, type CreationStage, type CreationDraft, type ModelCreationKind } from '@/lib/model3d/modeling/creation/creationSource'
import { SHAPE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import { projectScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'
import { modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { collectModelSnapTargets } from '@/lib/model3d/modeling/object-tools/collectModelSnapTargets'
import { modelSceneOriginSnapTarget } from '@/lib/model3d/modeling/object-tools/modelAxisSnap'
import { snapIncrement } from '@/lib/snap/snapIncrement'
import { modelMeasurement } from '@/lib/model3d/measurement/modelMeasurement'
import { usePanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { modelSnapGridStep, modelSnapMoveEnabled, modelSnapRange, type ModelSnapSettings } from '@/lib/model3d/modeling/object-tools/modelSnapSettings'

interface Entry { anchor: ModelVector; basis: ChronoScene; view: ConstructionView; value: CreationDraft; stage: CreationStage; rect: DOMRect; element: HTMLElement; pointerId: number; lastX: number; lastY: number; releaseY: number; releaseHeight: number | undefined; invalid?: boolean; step: number; snap(point: ModelVector): ModelVector }
/** One exclusive creation transaction per pane. Pressed base drags reuse the
 * shared2D pointer owner; a bounded hover listener owns only the second stage.
 * Rectangular base samples use the same original snapped press as modifiers change.
 * Runtime previews never enter source/Undo. Blur, stale source, scope changes,
 * cancel and unmount release both owners and the transaction without a command. */
export function useModelCreation(model: ModelClipEditor, resource: Model3DResource | undefined, lookup: ModelResourceLookup,
  view: ModelInspection, width: number, height: number, enabled: boolean, scope: string, settings: ModelSnapSettings,
  onCreated: (selection: ModelSelection) => void, onActive: (active: boolean) => void) {
  const ownerWindow = usePanelOwnerDocument()?.defaultView
  const [kind, setKind] = useState<ModelCreationKind>(), [plane, setPlane] = useState<ConstructionPlane>('xz')
  const [radialSegments, setRadialSegments] = useState(DEFAULT_PRIMITIVE_RADIAL_SEGMENTS)
  const [wireColor, setWireColor] = useState('#67e8f9')
  const [draft, setDraft] = useState<CreationDraft>(), [stage, setStage] = useState<CreationStage>('base'), [error, setError] = useState<string>()
  const entry = useRef<Entry>(), pressed = useRef<PointerGestureSession>(), latest = useRef(model); latest.current = model
  const scheduled = useRef<number>(), pending = useRef<(() => void)>()
  const stopFrame = () => { if (scheduled.current !== undefined) cancelAnimationFrame(scheduled.current); scheduled.current = undefined; pending.current = undefined }
  const queue = (sample: () => void) => { pending.current = sample; if (scheduled.current === undefined) scheduled.current = requestAnimationFrame(() => { const run = pending.current; scheduled.current = undefined; pending.current = undefined; run?.() }) }
  const cancel = (exit = true) => {
    stopFrame(); const active = entry.current; entry.current = undefined
    pressed.current?.cancel('escape'); pressed.current = undefined
    if (active) { latest.current.editor.cancelTransaction(); onActive(false) }
    setDraft(undefined); setError(undefined); setStage('base'); if (exit) setKind(undefined)
  }
  const publish = (value: CreationDraft) => { stopFrame(); if (entry.current) { entry.current.value = value; entry.current.invalid = false } setDraft(value); setError(undefined) }
  const commit = () => {
    const active = entry.current
    if (!active || active.invalid || !resource?.inventory) return
    try {
      if (!enabled || latest.current.editor.getCommittedScene() !== active.basis) throw new Error('The source changed. Restart creation.')
      const command = makeModel3DCreationCommand(active.basis, active.basis.layers[0].id, resource.inventory, active.value)
      pressed.current?.dispose(); pressed.current = undefined
      latest.current.editor.commitTransaction(command)
      entry.current = undefined; onActive(false); setDraft(undefined); setStage('base'); setError(undefined)
      onCreated({ instanceId: ['rectangle', 'circle', 'ellipse'].includes(active.value.kind) ? SHAPE_SELECTION_INSTANCE : PRIMITIVE_SELECTION_INSTANCE, nodeId: active.value.id })
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const advance = () => {
    const active = entry.current
    if (!active) return
    if (active.invalid) return
    const d = creationDimensions(active.value)
    if (d.radius < .001 || ['box', 'plane', 'rectangle'].includes(active.value.kind) && Math.min(d.width, d.depth) < .001) { setError('Draw a base of at least1mm.'); return }
    if (active.stage === 'base' && ['box', 'cylinder', 'cone', 'ellipse'].includes(active.value.kind)) {
      pressed.current?.dispose(); pressed.current = undefined
      const value = active.value, base = value.kind === 'box' ? { x: (value.start.x + value.end.x) / 2, y: (value.start.y + value.end.y) / 2, z: (value.start.z + value.end.z) / 2 } : value.start
      active.releaseY = active.lastY
      active.releaseHeight = constructionHeight(active.view, value.plane, base, active.lastX - active.rect.left, active.lastY - active.rect.top)
      active.stage = 'secondary'; setStage('secondary')
    }
    else commit()
  }
  const acquire = (element: HTMLElement, pointerId: number, numeric = false) => {
    if (!kind || !enabled || !resource?.inventory || latest.current.editor.isTransactionActive()) return
    latest.current.playback.handlePause()
    const basis = latest.current.editor.getCommittedScene(), rect = element.getBoundingClientRect()
    const frozen: ConstructionView = { camera: { ...view.camera }, width, height, near: view.clipNear ?? .001, far: view.clipFar ?? 10000, data: latest.current.previewLayer.model3d! }
    const f = constructionFrame(plane), step = modelSnapGridStep(settings, modelMeasurement(frozen.data))
    const project = (point: { x: number; y: number; z: number }) => projectScenePoint(new Vector3(point.x, point.y, point.z).applyMatrix4(modelScenePlacementMatrix(frozen.data)), frozen.camera, width, height, frozen.near, frozen.far)
    const inspector = resource.inspector
    const moveSnap = modelSnapMoveEnabled(settings)
    const targets = moveSnap && inspector?.poly ? collectModelSnapTargets(frozen.data, '', settings,
      id => inspector.poly!.project(frozen.data, id, width, height, { ...view, polyXray: false, polySnapMidpoints: settings.midpoints }, lookup),
      (id, x, y) => { const hit = inspector.pick(frozen.data, x, y, width, height, view, lookup); return !hit || hit.instanceId === PRIMITIVE_SELECTION_INSTANCE && hit.nodeId === id })
      : moveSnap && settings.sceneOrigin ? [modelSceneOriginSnapTarget] : []
    const snap = (point: { x: number; y: number; z: number }) => {
      const p = new Vector3(point.x, point.y, point.z), screen = project(point)
      let best = settings.radiusPx ?? modelSnapRange.radiusPx.fallback, chosen: Vector3 | undefined
      for (const target of targets) {
        // Acquire only coplanar targets: projecting an off-plane vertex would
        // imply a surface snap while silently changing its actual location.
        const q = new Vector3(target.point.x, target.point.y, target.point.z)
        if (Math.abs(q.dot(f.n)) > 1e-6) continue
        const s = project(target.point), distance = s && screen ? Math.hypot(s.x - screen.x, s.y - screen.y) : Infinity
        if (distance < best) { best = distance; chosen = q }
      }
      if (chosen) return { x: chosen.x, y: chosen.y, z: chosen.z }
      const u = step ? snapIncrement(p.dot(f.u), step) : p.dot(f.u), v = step ? snapIncrement(p.dot(f.v), step) : p.dot(f.v)
      p.copy(f.u).multiplyScalar(u).addScaledVector(f.v, v); return { x: p.x, y: p.y, z: p.z }
    }
    const radial = ['sphere', 'cylinder', 'cone', 'circle', 'ellipse'].includes(kind)
    const initialEnd = radial ? f.u.clone().multiplyScalar(.5) : f.u.clone().add(f.v)
    const value: CreationDraft = { id: `create_${crypto.randomUUID().replaceAll('-', '')}`, kind, plane, start: { x: 0, y: 0, z: 0 }, end: { x: initialEnd.x, y: initialEnd.y, z: initialEnd.z }, height: numeric ? 1 : 0, secondRadius: numeric ? 1 : 0, radialSegments }
    latest.current.editor.beginTransaction(); onActive(true)
    entry.current = { anchor: value.start, basis, view: frozen, rect, element, value, stage: numeric ? 'secondary' : 'base', pointerId, lastX: 0, lastY: 0, releaseY: 0, releaseHeight: 0, step, snap }
    setStage(numeric ? 'secondary' : 'base'); publish(value); return entry.current
  }
  const sampleBase = ({ clientX: x, clientY: y, metaKey, shiftKey }: PointerGestureSample) => {
    const active = entry.current
    if (!active) return
    active.lastX = x; active.lastY = y
    const { kind, plane } = active.value
    const point = constructionPoint(active.view, plane, x - active.rect.left, y - active.rect.top)
    if (!point) {
      active.invalid = true
      setError('The ray is parallel to or outside the construction plane. Change the view or use numeric creation.')
      return
    }
    const end = active.snap(point)
    const base = kind === 'box' || kind === 'plane' || kind === 'rectangle'
      ? rectangularCreationBase(plane, active.anchor, end, metaKey, shiftKey)
      : { start: active.anchor, end }
    publish({ ...active.value, ...base })
  }
  const sampleSecondary = (x: number, y: number) => {
    const active = entry.current
    if (!active || active.stage !== 'secondary') return
    const value = active.value, f = constructionFrame(value.plane)
    if (value.kind === 'ellipse') {
      const point = constructionPoint(active.view, value.plane, x - active.rect.left, y - active.rect.top)
      if (!point) { active.invalid = true; setError('The cursor is outside the construction plane.'); return }
      const axis = new Vector3(value.end.x - value.start.x, value.end.y - value.start.y, value.end.z - value.start.z).normalize(), second = f.n.cross(axis)
      const r = Math.abs(new Vector3(point.x - value.start.x, point.y - value.start.y, point.z - value.start.z).dot(second))
      publish({ ...value, secondRadius: active.step ? Math.abs(snapIncrement(r, active.step)) : r }); return
    }
    const base = ['box', 'plane'].includes(value.kind) ? { x: (value.start.x + value.end.x) / 2, y: (value.start.y + value.end.y) / 2, z: (value.start.z + value.end.z) / 2 } : value.start
    const closest = active.releaseHeight === undefined ? undefined : constructionHeight(active.view, value.plane, base, x - active.rect.left, y - active.rect.top)
    if (active.releaseHeight !== undefined && closest === undefined) { active.invalid = true; setError('The height axis is parallel to this ray. Use numeric height.'); return }
    const world = new Vector3(base.x, base.y, base.z).applyMatrix4(modelScenePlacementMatrix(active.view.data))
    const projection = projectScenePoint(world, active.view.camera, width, height, active.view.near, active.view.far)
    const h = closest === undefined ? (active.releaseY - y) * (projection?.metresPerPixel ?? 0) / active.view.data.scale : closest - (active.releaseHeight ?? 0)
    publish({ ...value, height: active.step ? snapIncrement(h, active.step) : h })
  }
  const begin = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!kind) return false
    event.preventDefault(); event.stopPropagation()
    if (event.button !== 0) { cancel(); return true }
    if (entry.current) return true
    try {
      const active = acquire(event.currentTarget, event.pointerId)
      if (!active) return true
      const point = constructionPoint(active.view, plane, event.clientX - active.rect.left, event.clientY - active.rect.top)
      if (!point) { cancel(false); setError('Choose a view facing the construction plane, or use numeric creation.'); return true }
      active.lastX = event.clientX; active.lastY = event.clientY
      const start = active.snap(point)
      active.anchor = start
      publish({ ...active.value, start, end: start })
      pressed.current = new PointerGestureSession({ eventTarget: ownerWindow ?? window, move: p => queue(() => sampleBase(p)), up: p => {
        stopFrame();
        sampleBase(p); pressed.current = undefined
        const a = entry.current
        if (!a) return

        advance()
      }, cancel: () => cancel(false), error: failure => setError(String(failure)), diagnostics: { owner: 'model3d.creation.base' } }, { pointerId: event.pointerId, currentTarget: event.currentTarget, button: 0 })
    } catch (failure) { cancel(false); setError(String(failure)) }
    return true
  }
  useEffect(() => {
    if (!kind || !ownerWindow) return
    const move = (e: PointerEvent) => { if (entry.current?.stage === 'secondary' && e.pointerId === entry.current.pointerId && !e.buttons && e.target === entry.current.element) queue(() => sampleSecondary(e.clientX, e.clientY)) }
    const down = (e: PointerEvent) => {
      if (entry.current?.stage !== 'secondary' || e.pointerId !== entry.current.pointerId || e.target !== entry.current.element) return
      e.preventDefault(); e.stopImmediatePropagation(); stopFrame(); e.button === 0 ? (sampleSecondary(e.clientX, e.clientY), commit()) : cancel()
    }
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape' && e.key !== 'Enter') return
      if (e.key === 'Enter' && (!entry.current || !entry.current.element.parentElement?.contains(e.target as Node))) return
      if (e.key === 'Enter' && (e.target as Element | null)?.closest?.('button,select')) return
      e.preventDefault(); e.stopImmediatePropagation(); const sample = pending.current; stopFrame(); sample?.(); if ((e.target as Element | null)?.tagName === 'INPUT') (e.target as HTMLInputElement).blur(); e.key === 'Escape' ? cancel() : advance() }
    const abort = () => cancel()
    ownerWindow.addEventListener('pointermove', move, true); ownerWindow.addEventListener('pointerdown', down, true); ownerWindow.addEventListener('keydown', key, true)
    ownerWindow.addEventListener('blur', abort); ownerWindow.addEventListener('pointercancel', abort)
    return () => { ownerWindow.removeEventListener('pointermove', move, true); ownerWindow.removeEventListener('pointerdown', down, true); ownerWindow.removeEventListener('keydown', key, true); ownerWindow.removeEventListener('blur', abort); ownerWindow.removeEventListener('pointercancel', abort) }
  })
  useEffect(() => { if (!enabled) cancel() }, [enabled])
  useEffect(() => () => { if (entry.current) cancel() }, [scope])
  useEffect(() => { if (entry.current && model.editor.getCommittedScene() !== entry.current.basis) cancel() }, [model.editor.scene])
  const preview = useMemo(() => {
    try { if (draft && resource?.inventory && entry.current) return commitCreation(entry.current.view.data, resource.inventory, draft) }
    catch { /* Incomplete base/height stays a runtime wire. */ }
  }, [draft, resource?.inventory])
  return { kind, plane, draft, stage, error, preview, begin, cancel, advance, publish, wireColor, setWireColor, radialSegments,
    setRadialSegments: (count: number) => {
      setRadialSegments(count)
      if (entry.current) {
        entry.current.value = { ...entry.current.value, radialSegments: count }
        setDraft(entry.current.value)
      }
    },
    arm: (next: ModelCreationKind) => { cancel(); latest.current.playback.handlePause(); setKind(next) },
    setPlane: (next: ConstructionPlane) => { cancel(false); setPlane(next) },
    numeric: (element: HTMLElement) => { try { acquire(element, -1, true) } catch (failure) { setError(String(failure)) } },
  }
}
