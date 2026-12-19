'use client'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { defaultViewportHelperColor, formatViewportLength, helperAngle, helperPointCount, type ViewportCalibration, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import type { ViewportHelperController } from './useViewportHelpers'
import { isAccelerationHelperKind } from '@/lib/geometry/guides/physicsHelper'
import { circleDisplay, helperName, linePurpose, viewportArea } from '@/lib/geometry/guides/ViewportMeasurement'
import { useHelperTransform, type HelperInteraction } from './useHelperTransform'
import { helperHandles, helperVertices } from '@/lib/geometry/guides/helperHandles'
import { boundaryMeasures } from '@/lib/geometry/guides/measurementGeometry'
import { useEffect, useState } from 'react'
import { InlineMeasurement, type InlineTarget } from './InlineMeasurement'

/** Render guide geometry and measurement labels in the interactive SVG only. */
export function ViewportHelpersOverlay({ tool, zoom, interaction }: { tool: ViewportHelperController; zoom: number; interaction?: HelperInteraction }) {
  const { drag, gizmo, resize } = useHelperTransform(tool, zoom, interaction)
  const [editing,setEditing] = useState<InlineTarget>()
  const selected = tool.selection?.selected
  useEffect(() => { setEditing(undefined) },[selected?.[0]?.id,selected?.length,tool.kind,tool.blocked])
  const scale = (point: Vec2) => ({ x: point.x * zoom, y: point.y * zoom })
  const preview = tool.kind && tool.kind !== 'tangent' && tool.pointer && tool.draft.length < helperPointCount[tool.kind]
    ? { id: 'helper-draft', kind: tool.kind, points: [...tool.draft, tool.pointer], color: '#facc15' } : null
  return <><svg className="pointer-events-none absolute inset-0 z-[45] h-full w-full overflow-visible" aria-label="Viewport helpers">
    {tool.helpers.map((helper, index) => {
      if (helper.hidden) return null
      const interactive = !!tool.selection && !tool.kind && !tool.blocked
      const selected = tool.selection?.ids.has(helper.id)
      return <g key={helper.id} role={interactive ? 'button' : undefined} tabIndex={interactive ? 0 : undefined}
        aria-label={helperName(helper, index)} aria-pressed={selected}
        onContextMenu={event => { if (interactive) tool.selection?.context(helper.id, event) }}
        className={interactive ? 'pointer-events-auto cursor-pointer focus-visible:outline focus-visible:outline-blue-400' : undefined}
        onPointerDown={event => {
          if (!interactive || event.button !== 0) return
          event.stopPropagation()
          if (drag?.(event, helper)) return
          tool.selection?.select(helper.id, event.shiftKey || event.ctrlKey || event.metaKey)
        }}
        onKeyDown={event => {
          if (!interactive || (event.key !== 'Enter' && event.key !== ' ')) return
          event.stopPropagation(); event.preventDefault()
          tool.selection?.select(helper.id, event.shiftKey || event.ctrlKey || event.metaKey)
        }}>
        <HelperMark helper={helper} zoom={zoom} calibration={tool.calibration} edit={interactive && selected && !helper.locked &&
          !['point','wind','gravity'].includes(helper.kind) ? setEditing : undefined} />
        {selected && tool.selection?.selected.length === 1 && resize && helperHandles(helper, zoom).map(handle =>
          <g key={handle.id} data-helper-handle={handle.id} className={handle.move ? 'cursor-move' : 'cursor-crosshair'}
            transform={`translate(${handle.point.x * zoom} ${handle.point.y * zoom})`}
            onPointerDown={event => resize(event, helper, handle)}>
            <title>{handle.label}</title>
            <circle r={10} fill="transparent" />
            {handle.move ? <circle r={4} stroke="white" fill="#2563eb" /> :
              <rect x={-4} y={-4} width={8} height={8} stroke="#2563eb" fill="white" strokeWidth={1.5} />}
          </g>)}
      </g>
    })}
    {preview ? <HelperMark helper={preview} zoom={zoom} calibration={tool.calibration} preview /> :
      tool.draft.map((point, index) => <circle key={index} cx={point.x * zoom} cy={point.y * zoom} r={4} fill="#facc15" />)}
    {tool.candidates.map((point, index) => {
      const from = scale(tool.draft[0]), target = scale(point)
      return <g key={index}>
        <line x1={from.x} y1={from.y} x2={target.x} y2={target.y} stroke="#facc15" strokeDasharray="4 3" />
        <circle cx={target.x} cy={target.y} r={7} fill="#422006" stroke="#facc15" strokeWidth={2}
          className="pointer-events-auto cursor-crosshair" tabIndex={0} role="button" aria-label={`Tangent contact ${index + 1}`}
          onPointerDown={event => { event.preventDefault(); event.stopPropagation(); tool.contact(point) }}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault(); event.stopPropagation(); tool.contact(point)
          }} />
      </g>
    })}
  </svg>{gizmo}{editing && tool.selection && selected?.length===1 && editing.id===selected[0].id &&
    <InlineMeasurement target={editing} state={tool.selection} helper={selected[0]} close={()=>setEditing(undefined)} />}</>
}

/** Draw geometry independently of tool input, using calibrated labels only. */
function HelperMark({ helper, zoom, calibration, preview = false, edit }: {
  helper: ViewportHelper; zoom: number; calibration: ViewportCalibration; preview?: boolean
  edit?(target: InlineTarget):void
}) {
  const [a, b, c] = helper.points
  const stroke = helper.color ?? defaultViewportHelperColor
  const format = (distance: number) => formatViewportLength(distance, calibration)
  const dx = b ? b.x - a.x : 0, dy = b ? b.y - a.y : 0
  const radius = Math.hypot(dx, dy)
  const angle = c ? helperAngle(a, b, c) : null
  const heading = b ? Math.atan2(dy, dx) * 180 / Math.PI : 0
  const polygon = helper.kind === 'polygon' || helper.kind === 'triangle'
  const vertices = polygon ? helperVertices(helper) : []
  const polygonArea = polygon && boundaryMeasures(vertices, true).area
  const display = circleDisplay(helper)
  const round = ['circle', 'diameter', 'radius'].includes(helper.kind)
  const segment = helper.kind === 'guideLine' || helper.kind === 'distance'
  const purpose = linePurpose(helper)
  const extend = segment && purpose === 'construction' && radius > 1e-8 ? 1e5 / (zoom * radius) : 0
  const circleLabel = [display.radius && 'R ' + format(radius), display.diameter && 'Ø ' + format(2 * radius),
    display.circumference && 'C ' + format(2 * Math.PI * radius),
    display.area && 'A ' + Number(viewportArea(Math.PI * radius ** 2, calibration).toFixed(3)) + ' ' + calibration.unit + '²'].filter(Boolean).join(' · ')
  const labels = {
    ellipse: `${format(Math.abs(dx))} × ${format(Math.abs(dy))}`,
    triangle: polygonArea ? 'A ' + Number(viewportArea(polygonArea, calibration).toFixed(3)) + ' ' + calibration.unit + '²' : 'Triangle',
    polygon: (helper.sides ?? 6) + ' sides · R ' + format(radius),
    point: 'Point', box: `${format(Math.abs(dx))} × ${format(Math.abs(dy))}`,
    distance: `${format(radius)} (X ${format(Math.abs(dx))}, Y ${format(Math.abs(dy))})`,
    radius: 'R ' + format(radius), diameter: 'Ø ' + format(radius * 2),
    angle: angle === null ? 'Undefined angle' : angle.toFixed(1) + '°',
    circle: 'Ø ' + format(radius * 2), guideLine: format(radius),
    tangent: 'Tangent ' + heading.toFixed(1) + '°',
    ground: 'Ground', collider: helper.physics?.layerId ? 'Linked Collider' : 'Collider',
    gravity: 'Gravity · ' + Number(helper.physics?.magnitude?.toFixed(2) ?? 9.81) + ' m/s²',
    wind: 'Wind · ' + Number(helper.physics?.magnitude?.toFixed(2) ?? 1) + ' m/s²',
  }
  const line = (from: Vec2, to: Vec2) => <line x1={from.x * zoom} y1={from.y * zoom} x2={to.x * zoom} y2={to.y * zoom}
    stroke={stroke} strokeWidth={1.25} strokeDasharray="5 3" />
  const labelAt = b ?? a
  const rectangle = helper.kind === 'box' || helper.kind === 'ground' || helper.kind === 'collider'
  const field = isAccelerationHelperKind(helper.kind)
  return <g data-helper-id={preview ? undefined : helper.id} data-helper-preview={preview || undefined} opacity={preview ? .82 : undefined}>
    {b && helper.kind === 'ellipse' && <ellipse cx={a.x*zoom} cy={a.y*zoom} rx={Math.abs(dx)*zoom}
      ry={Math.abs(dy)*zoom} stroke={stroke} fill="none" />}
    {polygon && <polygon points={vertices.map(p => p.x*zoom + ',' + p.y*zoom).join(' ')} stroke={stroke} fill="none" />}
    {b && rectangle && <rect x={Math.min(a.x, b.x) * zoom} y={Math.min(a.y, b.y) * zoom}
      width={Math.abs(dx) * zoom} height={Math.abs(dy) * zoom} stroke={stroke} fill="none" strokeDasharray="5 3" />}
    {b && (helper.kind === 'circle' || helper.kind === 'radius' || helper.kind === 'diameter') &&
      <circle cx={a.x * zoom} cy={a.y * zoom} r={radius * zoom} stroke={stroke} fill="none" />}
    {b && round && (display.radius || display.diameter && (helper.kind !== 'circle' || helper.circleLabels)) &&
      line(display.diameter ? { x: a.x - dx, y: a.y - dy } : a, b)}
    {b && !rectangle && !round && !polygon && helper.kind !== 'ellipse' && line(extend ? { x: a.x - dx * extend, y: a.y - dy * extend } : a,
      extend ? { x: b.x + dx * extend, y: b.y + dy * extend } : b)}
    {b && field && radius > 1e-8 && <path d="M-9 -4L0 0L-9 4" transform={`translate(${b.x * zoom} ${b.y * zoom}) rotate(${heading})`}
      fill="none" stroke={stroke} strokeWidth={1.5} />}
    {field && helper.physics?.radiusPx && <circle cx={a.x * zoom} cy={a.y * zoom} r={helper.physics.radiusPx * zoom}
      stroke={stroke} strokeDasharray="5 4" fill="none" opacity={.65} />}
    {c && !polygon && line(b, c)}
    {helper.points.map((point, index) => round && !index && !display.center ? null :
      <circle key={index} cx={point.x * zoom} cy={point.y * zoom} r={3} fill={stroke} />)}
    {(!preview || helper.points.length === helperPointCount[helper.kind]) &&
      <text x={labelAt.x * zoom + 7} y={labelAt.y * zoom - 7} fontSize={11} fill={stroke} stroke="#111827" strokeWidth={3}
        onDoubleClick={edit ? event=>{event.stopPropagation();edit({id:helper.id,x:event.clientX,y:event.clientY,doc:event.currentTarget.ownerDocument})}:undefined}
        style={edit?{cursor:'text'}:undefined}
        paintOrder="stroke">{helper.name && helper.kind !== 'point' ? helper.name + ' · ' : ''}
        {round ? circleLabel : segment && purpose !== 'measurement' ?
          purpose === 'construction' ? 'Construction line' : 'Guide line' : helper.kind === 'point' && helper.name ? helper.name : labels[helper.kind]}</text>}
  </g>
}
