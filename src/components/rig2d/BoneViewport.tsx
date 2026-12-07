'use client'

import { useEffect, useMemo, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { canvasPointerWorld } from '@/components/canvas/interactions/canvasCoordinates'
import { getLayerValue, type OverrideMap } from '@/lib/evaluator'
import { distance, type Vec2 } from '@/lib/geometry/CoordinateSystem'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import { LayerDrawVisibility } from '@/lib/render/visibility/LayerDrawVisibility'
import { rigBoneLocalSegment } from '@/lib/rig2d/boneGeometry'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import { CanvasSelectionEligibility } from '@/lib/selection/CanvasSelectionEligibility'
import type { ChronoScene } from '@/lib/types'

/** The host owns tool activation and source edits. Click coordinates are flat
 * composition pixels. A successful commit returns the new bone's stable ID. */
export interface BoneAuthoring {
  active: boolean
  onCommit(start: Vec2, end: Vec2, driverId?: string): string | undefined
  onCancel(): void
}

interface DisplayedBone {
  id: string
  name: string
  start: Vec2
  tip: Vec2
  selectable: boolean
}

interface FrameStamp {
  document: AbortSignal
  revision: number
  timeMs: number
}

type Draft = FrameStamp & ({ point: Vec2; driverId?: string } | { driverId: string })

/** Borrow evaluated matrices and visibility from the isolated display tree.
 * Bone paths need only group transforms and flags, so projection never
 * evaluates neighboring mesh deformation. Endpoints are composition pixels. */
function displayedBones(scene: ChronoScene, timeMs: number, overrides: OverrideMap): DisplayedBone[] {
  if (!scene.layers.some(layer => layer.bone2d)) return []
  const layers = scene.layers.map(layer => {
    const hiddenValue = overrides.get(`layers.${layer.id}.hidden`), soloValue = overrides.get(`layers.${layer.id}.solo`)
    const hidden = typeof hiddenValue === 'boolean' ? hiddenValue : layer.hidden
    const solo = typeof soloValue === 'boolean' ? soloValue : layer.solo
    return hidden === layer.hidden && solo === layer.solo ? layer : { ...layer, hidden, solo }
  })
  const index = new LayerIndex(layers)
  const visibility = new LayerDrawVisibility(layers, timeMs, index)
  const eligible = new CanvasSelectionEligibility(layers, timeMs, overrides)
  const world = createLayerWorldMatrixResolver(scene, timeMs, overrides, index)
  return layers.flatMap(layer => {
    const segment = rigBoneLocalSegment(layer, overrides)
    if (!segment || Array.from(index.ancestorIds([layer.id])).some(id => {
      const ancestor = index.get(id)!
      return !visibility.sceneChild(ancestor) || getLayerValue(overrides, id, 'opacity', ancestor.opacity) <= 0
    })) return []
    const matrix = world(layer)
    return [{ id: layer.id, name: layer.name, start: matrix.applyToPoint(segment.start),
      tip: matrix.applyToPoint(segment.end), selectable: eligible.accepts(layer) }]
  })
}

/** Keep tip hit radius constant in CSS pixels. Scene order resolves an exact
 * tie so the topmost eligible bone wins at a shared joint. */
function closestTip(bones: readonly DisplayedBone[], point: Vec2, zoom: number): DisplayedBone | undefined {
  let closest: DisplayedBone | undefined
  let radius = 9 / zoom
  for (const bone of bones) {
    if (!bone.selectable) continue
    const gap = distance(bone.tip, point)
    if (gap <= radius) { closest = bone; radius = gap }
  }
  return closest
}

/** Reuse a clicked point only within its captured document, source and frame.
 * Linked starts come from the current displayed tip of the same stable ID. */
function draftStart(draft: Draft | null, bones: readonly DisplayedBone[], stamp: FrameStamp): Vec2 | undefined {
  if (!draft || draft.document !== stamp.document || draft.document.aborted ||
    draft.timeMs !== stamp.timeMs || draft.revision !== stamp.revision) return
  return draft.driverId ? bones.find(bone => bone.id === draft.driverId && bone.selectable)?.tip
    : ('point' in draft ? draft.point : undefined)
}

interface GestureProps {
  authoring: BoneAuthoring
  bones: readonly DisplayedBone[]
  zoom: number
  timeMs: number
  document: AbortSignal
  getRevision: () => number
  canvasRef: RefObject<HTMLCanvasElement>
  viewportRef: RefObject<HTMLDivElement>
  panMode: boolean
}

/** Temporary viewport-wide click surface, scoped to one armed draw session.
 * Escape and secondary click discard pending points. Each pair delegates one
 * command to the host, then reuses the resulting bone tip at the new revision. */
function BoneDrawingGesture({ authoring, bones, zoom, timeMs, document, getRevision, canvasRef, viewportRef, panMode }: GestureProps) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [cursor, setCursor] = useState<Vec2 | null>(null)
  const cancel = authoring.onCancel
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault(); event.stopImmediatePropagation(); cancel()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [cancel])

  const stamp = { document, revision: getRevision(), timeMs }
  const start = draftStart(draft, bones, stamp)
  const tip = !start && cursor ? closestTip(bones, cursor, zoom) : undefined
  const pointer = (event: MouseEvent) => canvasRef.current && canvasPointerWorld(canvasRef.current, event.clientX, event.clientY)
  const choose = (event: MouseEvent) => {
    if (event.button !== 0 || panMode || document.aborted) return
    event.preventDefault(); event.stopPropagation()
    const point = pointer(event)
    if (!point) return
    const current = { document, revision: getRevision(), timeMs }
    const from = draftStart(draft, bones, current)
    if (!from) {
      const driver = closestTip(bones, point, zoom)
      setDraft({ ...current, point, driverId: driver?.id })
      setCursor(point)
      return
    }
    const driverId = authoring.onCommit(from, point, draft?.driverId)
    if (driverId) setDraft({ ...current, revision: getRevision(), driverId })
    setCursor(point)
  }

  return <>
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[32] h-full w-full overflow-visible">
      {start && <circle cx={start.x * zoom} cy={start.y * zoom} r="5" fill="#082f49" stroke="#7dd3fc" strokeWidth="2" />}
      {start && cursor && <line x1={start.x * zoom} y1={start.y * zoom} x2={cursor.x * zoom} y2={cursor.y * zoom}
        stroke="#7dd3fc" strokeWidth="2" strokeDasharray="6 4" />}
      {tip && <circle cx={tip.tip.x * zoom} cy={tip.tip.y * zoom} r="9" fill="none" stroke="#f8fafc" strokeWidth="2" />}
    </svg>
    {viewportRef.current && !panMode && createPortal(<div role="region" aria-label="Draw bones" data-testid="bone-draw-surface"
      className="absolute inset-0 z-50 cursor-crosshair touch-none" onClick={choose}
      onPointerDown={event => { if (event.button !== 1) event.stopPropagation() }}
      onPointerMove={event => setCursor(pointer(event))} onPointerLeave={() => setCursor(null)}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); cancel() }}>
      <span role="status" className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded border border-sky-500 bg-slate-950/95 px-3 py-1.5 text-xs text-sky-100">
        {start ? 'Click the bone tip' : 'Click a start point or an existing bone tip'} · Esc to finish
      </span>
    </div>, viewportRef.current)}
  </>
}

interface BoneViewportProps extends Omit<GestureProps, 'bones'> {
  scene: ChronoScene
  overrides: OverrideMap
  selection: ReadonlySet<string>
  onBonePointerDown(id: string, event: PointerEvent): void
}

/** Draw actual bone geometry as editor chrome. Thin transparent strokes proxy
 * selection and transform through the normal layer gesture, beside the rig's
 * existing IK markers. The armed drawing surface owns ordinary clicks only. */
export function BoneViewport({ scene, overrides, selection, onBonePointerDown, ...gesture }: BoneViewportProps) {
  const { authoring, timeMs, zoom, panMode } = gesture
  const bones = useMemo(() => displayedBones(scene, timeMs, overrides), [scene, timeMs, overrides])
  return <>
    <svg aria-label="Rig bones" className="pointer-events-none absolute inset-0 z-[29] h-full w-full overflow-visible">
      {bones.map(({ id, name, start, tip, selectable }) => {
        const x1 = start.x * zoom, y1 = start.y * zoom, x2 = tip.x * zoom, y2 = tip.y * zoom
        const selected = selection.has(id)
        const color = selected ? '#7dd3fc' : '#7897c2'
        return <g key={id} aria-label={name} data-rig-bone={id} opacity={selectable ? 1 : .55}>
          <title>{name}</title>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#0b1220" strokeWidth="7" strokeLinecap="round" />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={selected ? 4 : 2.5} strokeLinecap="round" />
          <circle cx={x1} cy={y1} r="5" fill="#0b1220" stroke={color} strokeWidth="2" />
          <circle cx={x2} cy={y2} r="4" fill={color} stroke="#0b1220" strokeWidth="1.5" data-rig-bone-tip={id} />
          {selectable && !authoring.active && !panMode && <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent"
            strokeWidth="14" strokeLinecap="round" style={{ pointerEvents: 'stroke' }} data-rig-bone-hit={id}
            onPointerDown={event => onBonePointerDown(id, event)} />}
        </g>
      })}
    </svg>
    {authoring.active && <BoneDrawingGesture {...gesture} bones={bones} />}
  </>
}
