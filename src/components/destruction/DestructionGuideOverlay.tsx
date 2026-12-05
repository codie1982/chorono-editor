'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { FRACTURE_MAX_GUIDE_RADIUS_PX, FRACTURE_MIN_GUIDE_RADIUS_PX } from '@/lib/fracture/FractureVariableDistribution'

export interface DestructionInfluenceGuide extends Vec2 {
  readonly helperId: string
  readonly radiusPx: number
  readonly locked?: boolean
}

interface Props {
  readonly guides: readonly DestructionInfluenceGuide[]
  readonly width: number
  readonly height: number
  readonly zoom: number
  readonly documentSignal?: AbortSignal
  readonly selectedGuideId?: string | null
  readonly interactive: boolean
  onSelectGuide(id: string): void
  onMoveCenter(id: string, point: Vec2): void
  onChangeRadius(id: string, radiusPx: number): void
  snap?(point: Vec2): Vec2
}

type Handle = 'center' | 'radius'
type Draft = { readonly id: string; readonly center: Vec2; readonly radiusPx: number; readonly angle: number }
type Gesture = { readonly session: PointerGestureSession; readonly guide: DestructionInfluenceGuide;
  readonly document?: AbortSignal; readonly handle: Handle }

const arrows = new Map<string, Vec2>([
  ['ArrowLeft', { x: -1, y: 0 }], ['ArrowRight', { x: 1, y: 0 }],
  ['ArrowUp', { x: 0, y: -1 }], ['ArrowDown', { x: 0, y: 1 }],
])

const radiusInRange = (radius: number) => Math.max(FRACTURE_MIN_GUIDE_RADIUS_PX, Math.min(FRACTURE_MAX_GUIDE_RADIUS_PX, radius))

/** Convert one native pointer sample to composition pixels in the live SVG
 * box. The initial grab offset is preserved and no display pixel ratio is applied. */
function pointerPosition(svg: SVGSVGElement, width: number, height: number, clientX: number, clientY: number): Vec2 | undefined {
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return undefined
  return { x: (clientX - rect.left) * width / rect.width, y: (clientY - rect.top) * height / rect.height }
}

/** Draw the composition-space influence of bound Point helpers. Pointer
 * movement updates only this view's draft. A live, unchanged binding receives
 * one terminal callback, while cancellation or unmount discards the draft.
 * A helper lock protects its center. The separate fracture radius stays editable. */
export function DestructionGuideOverlay(props: Props) {
  const { guides, width, height, zoom, selectedGuideId, interactive } = props
  const [draft, setDraft] = useState<Draft>()
  const root = useRef<SVGSVGElement>(null)
  const active = useRef<Gesture>()
  const latest = useRef(props)
  latest.current = props
  // Keep the two hit areas reachable even when the ring is only a pixel wide.
  const minimumRimDistance = 22 / zoom

  /** Verify that a gesture still targets the same editable helper and draft. */
  const isCurrent = (gesture: Gesture): boolean => {
    const host = latest.current
    const guide = host.guides.find(item => item.helperId === gesture.guide.helperId)
    return host.interactive && host.documentSignal === gesture.document && !gesture.document?.aborted && !!guide
      && guide.x === gesture.guide.x && guide.y === gesture.guide.y && guide.radiusPx === gesture.guide.radiusPx
      && (gesture.handle === 'radius' || !guide.locked)
  }

  useEffect(() => {
    if (active.current && !isCurrent(active.current)) active.current.session.cancel('pointercancel')
  })
  useEffect(() => () => { active.current?.session.dispose(); active.current = undefined }, [])

  const begin = (event: PointerEvent<SVGCircleElement>, guide: DestructionInfluenceGuide, handle: Handle) => {
    const svg = root.current, owner = svg?.ownerDocument.defaultView
    if (!interactive || event.button !== 0 || active.current || !svg || !owner) return
    const origin = pointerPosition(svg, width, height, event.clientX, event.clientY)
    if (!origin) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus()
    props.onSelectGuide(guide.helperId)
    if (guide.locked && handle === 'center') return
    const clientX = event.clientX, clientY = event.clientY

    const sample = (event: PointerGestureSample): Draft | undefined => {
      if (Math.hypot(event.clientX - clientX, event.clientY - clientY) < 3) return undefined
      const point = pointerPosition(svg, width, height, event.clientX, event.clientY)
      if (!point) return undefined
      const dx = point.x - origin.x, dy = point.y - origin.y
      if (handle === 'center') {
        const center = { x: guide.x + dx, y: guide.y + dy }
        return { id: guide.helperId, center: latest.current.snap?.(center) ?? center, radiusPx: guide.radiusPx, angle: 0 }
      }
      const startRim = Math.max(guide.radiusPx, minimumRimDistance)
      const rimX = startRim + dx
      return { id: guide.helperId, center: guide, radiusPx: radiusInRange(guide.radiusPx + Math.hypot(rimX, dy) - startRim),
        angle: Math.atan2(dy, rimX) }
    }

    const reset = () => { active.current = undefined; setDraft(undefined) }
    const session = new PointerGestureSession({ eventTarget: owner,
      move: event => {
        if (active.current && isCurrent(active.current)) setDraft(sample(event))
        else active.current?.session.cancel('pointercancel')
      },
      up: event => {
        const gesture = active.current
        const next = gesture && isCurrent(gesture) ? sample(event) : undefined
        reset()
        if (!next) return
        if (handle === 'radius' && next.radiusPx !== guide.radiusPx) latest.current.onChangeRadius(guide.helperId, next.radiusPx)
        if (handle === 'center' && (next.center.x !== guide.x || next.center.y !== guide.y)) latest.current.onMoveCenter(guide.helperId, next.center)
      },
      cancel: reset,
    }, { currentTarget: event.currentTarget, pointerId: event.pointerId, pointerType: event.pointerType })
    active.current = { session, guide, document: props.documentSignal, handle }
  }

  /** Keyboard edits use one composition px per key, or ten with Shift. */
  const adjust = (event: KeyboardEvent<SVGCircleElement>, guide: DestructionInfluenceGuide, handle: Handle) => {
    if (!interactive || active.current) return
    const direction = arrows.get(event.key)
    const activate = event.key === 'Enter' || event.key === ' '
    if (!direction && !activate) return
    event.preventDefault()
    event.stopPropagation()
    props.onSelectGuide(guide.helperId)
    if (!direction) return
    const step = event.shiftKey ? 10 : 1
    if (handle === 'radius') {
      const next = radiusInRange(guide.radiusPx + (direction.x - direction.y) * step)
      if (next !== guide.radiusPx) props.onChangeRadius(guide.helperId, next)
    } else if (!guide.locked) props.onMoveCenter(guide.helperId, { x: guide.x + direction.x * step, y: guide.y + direction.y * step })
  }

  if (!guides.length || !Number.isFinite(zoom) || zoom <= 0) return null
  return <svg ref={root} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
    className="pointer-events-none absolute inset-0 z-[46] h-full w-full overflow-visible"
    aria-label="Destruction point influences" data-destruction-guides="">
    {guides.map((guide, index) => {
      const preview = draft?.id === guide.helperId ? draft : undefined
      const center = preview?.center ?? guide, radius = preview?.radiusPx ?? guide.radiusPx
      const angle = preview?.angle ?? 0, selected = guide.helperId === selectedGuideId
      const rimDistance = Math.max(radius, minimumRimDistance)
      const rim = { x: center.x + rimDistance * Math.cos(angle), y: center.y + rimDistance * Math.sin(angle) }
      const color = selected ? '#facc15' : '#67e8f9'
      const handle = (kind: Handle, point: Vec2, label: string, mark: number) => <g>
        <circle cx={point.x} cy={point.y} r={mark / zoom} fill="#111827" stroke={color}
          strokeWidth={1.5} vectorEffect="non-scaling-stroke" aria-hidden="true" />
        {interactive && <circle cx={point.x} cy={point.y} r={10 / zoom} fill="transparent"
          role="button" tabIndex={0} aria-label={label}
          data-destruction-guide-handle={kind} data-helper-id={guide.helperId}
          className="pointer-events-auto focus-visible:stroke-white"
          style={{ touchAction: 'none', cursor: kind === 'center' ? guide.locked ? 'pointer' : 'move' : 'ew-resize' }}
          onPointerDown={event => begin(event, guide, kind)} onKeyDown={event => adjust(event, guide, kind)} />}
      </g>
      return <g key={guide.helperId} data-destruction-guide={guide.helperId} data-selected={selected}>
        <circle cx={center.x} cy={center.y} r={radius} fill="none" stroke={color} strokeOpacity={selected ? 1 : .68}
          strokeWidth={selected ? 1.65 : 1.25} strokeDasharray="5 4" vectorEffect="non-scaling-stroke"
          data-destruction-guide-ring="" />
        {selected && <line x1={center.x} y1={center.y} x2={rim.x} y2={rim.y}
          stroke={color} strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        {handle('center', center, `Point ${index + 1} center`, selected ? 5 : 3.5)}
        {selected && handle('radius', rim, `Point ${index + 1} influence radius`, 4.5)}
      </g>
    })}
  </svg>
}
