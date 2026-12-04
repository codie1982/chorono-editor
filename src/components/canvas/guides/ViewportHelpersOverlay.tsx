'use client'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { defaultViewportHelperColor, formatViewportLength, helperAngle, helperPointCount, type ViewportCalibration, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import type { ViewportHelperController } from './useViewportHelpers'
import { isAccelerationHelperKind } from '@/lib/geometry/guides/physicsHelper'

/** Render guide geometry and measurement labels in the interactive SVG only. */
export function ViewportHelpersOverlay({ tool, zoom }: { tool: ViewportHelperController; zoom: number }) {
  const scale = (point: Vec2) => ({ x: point.x * zoom, y: point.y * zoom })
  const preview = tool.kind && tool.kind !== 'tangent' && tool.pointer && tool.draft.length < helperPointCount[tool.kind]
    ? { id: 'helper-draft', kind: tool.kind, points: [...tool.draft, tool.pointer], color: '#facc15' } : null
  return <svg className="pointer-events-none absolute inset-0 z-[45] h-full w-full overflow-visible" aria-label="Viewport helpers">
    {tool.helpers.filter(helper => !helper.hidden).map(helper =>
      <HelperMark key={helper.id} helper={helper} zoom={zoom} calibration={tool.calibration} />)}
    {preview ? <HelperMark helper={preview} zoom={zoom} calibration={tool.calibration} preview /> :
      tool.draft.map((point, index) => <circle key={index} cx={point.x * zoom} cy={point.y * zoom} r={4} fill="#facc15" />)}
    {tool.candidates.map((point, index) => {
      const from = scale(tool.draft[0]), target = scale(point)
      return <g key={index}>
        <line x1={from.x} y1={from.y} x2={target.x} y2={target.y} stroke="#facc15" strokeDasharray="4 3" />
        <circle cx={target.x} cy={target.y} r={7} fill="#422006" stroke="#facc15" strokeWidth={2}
          className="pointer-events-auto cursor-crosshair" tabIndex={0} role="button" aria-label={`Tangent contact ${index + 1}`}
          onPointerDown={event => { event.preventDefault(); event.stopPropagation(); tool.finish('tangent', [tool.draft[0], point]) }}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault(); event.stopPropagation(); tool.finish('tangent', [tool.draft[0], point])
          }} />
      </g>
    })}
  </svg>
}

/** Draw geometry independently of tool input, using calibrated labels only. */
function HelperMark({ helper, zoom, calibration, preview = false }: {
  helper: ViewportHelper; zoom: number; calibration: ViewportCalibration; preview?: boolean
}) {
  const [a, b, c] = helper.points
  const stroke = helper.color ?? defaultViewportHelperColor
  const format = (distance: number) => formatViewportLength(distance, calibration)
  const dx = b ? b.x - a.x : 0, dy = b ? b.y - a.y : 0
  const radius = Math.hypot(dx, dy)
  const angle = c ? helperAngle(a, b, c) : null
  const heading = b ? Math.atan2(dy, dx) * 180 / Math.PI : 0
  const labels = {
    point: 'Point', box: `${format(Math.abs(dx))} × ${format(Math.abs(dy))}`,
    distance: `${format(radius)} (X ${format(Math.abs(dx))}, Y ${format(Math.abs(dy))})`,
    radius: 'R ' + format(radius), diameter: 'Ø ' + format(radius * 2),
    angle: angle === null ? 'Undefined angle' : angle.toFixed(1) + '°',
    circle: 'Ø ' + format(radius * 2), guideLine: format(radius),
    tangent: 'Tangent ' + heading.toFixed(1) + '°',
    ground: 'Ground', collider: helper.physics?.layerId ? 'Linked Collider' : 'Collider',
    gravity: 'Gravity', wind: 'Wind',
  }
  const line = (from: Vec2, to: Vec2) => <line x1={from.x * zoom} y1={from.y * zoom} x2={to.x * zoom} y2={to.y * zoom}
    stroke={stroke} strokeWidth={1.25} strokeDasharray="5 3" />
  const labelAt = b ?? a
  const rectangle = helper.kind === 'box' || helper.kind === 'ground' || helper.kind === 'collider'
  const field = isAccelerationHelperKind(helper.kind)
  return <g data-helper-id={preview ? undefined : helper.id} data-helper-preview={preview || undefined} opacity={preview ? .82 : undefined}>
    {b && rectangle && <rect x={Math.min(a.x, b.x) * zoom} y={Math.min(a.y, b.y) * zoom}
      width={Math.abs(dx) * zoom} height={Math.abs(dy) * zoom} stroke={stroke} fill="none" strokeDasharray="5 3" />}
    {b && (helper.kind === 'circle' || helper.kind === 'radius' || helper.kind === 'diameter') &&
      <circle cx={a.x * zoom} cy={a.y * zoom} r={radius * zoom} stroke={stroke} fill="none" />}
    {b && !rectangle && helper.kind !== 'circle' && line(helper.kind === 'diameter' ? { x: a.x - dx, y: a.y - dy } : a, b)}
    {b && field && radius > 1e-8 && <path d="M-9 -4L0 0L-9 4" transform={`translate(${b.x * zoom} ${b.y * zoom}) rotate(${heading})`}
      fill="none" stroke={stroke} strokeWidth={1.5} />}
    {field && helper.physics?.radiusPx && <circle cx={a.x * zoom} cy={a.y * zoom} r={helper.physics.radiusPx * zoom}
      stroke={stroke} strokeDasharray="5 4" fill="none" opacity={.65} />}
    {c && line(b, c)}
    {helper.points.map((point, index) => <circle key={index} cx={point.x * zoom} cy={point.y * zoom} r={3} fill={stroke} />)}
    {(!preview || helper.points.length === helperPointCount[helper.kind]) &&
      <text x={labelAt.x * zoom + 7} y={labelAt.y * zoom - 7} fontSize={11} fill={stroke} stroke="#111827" strokeWidth={3}
        paintOrder="stroke">{labels[helper.kind]}</text>}
  </g>
}
