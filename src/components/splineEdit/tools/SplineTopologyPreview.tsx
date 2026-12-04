import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { C, L, M, Q, pathToSvgString } from '@/lib/geometry/PathCommand'

/** Convert canonical line/quadratic/cubic controls to an open SVG path. */
function previewPath(edges: readonly Vec2[][]) {
  return pathToSvgString({ closed: false, commands: edges.flatMap(edge => {
    const [from, first, second] = edge, end = edge.at(-1)!
    const segment = edge.length === 2 ? L(end.x, end.y) : edge.length === 3 ? Q(first.x, first.y, end.x, end.y)
      : C(first.x, first.y, second.x, second.y, end.x, end.y)
    return [M(from.x, from.y), segment]
  }) })
}

/** Display read-only composition-space topology guides, with screen-stable
 * line thickness, dashes and target marker. */
export function SplineTopologyPreview({ zoom, preview, weld, radius, centers }: {
  zoom: number
  preview?: { original?: Vec2[][]; result?: Vec2[][] }
  weld?: { from: Vec2; to: Vec2; target?: Vec2 }
  radius?: number
  centers: readonly Vec2[]
}) {
  if (!preview?.original && !weld && !centers.length) return null
  const ring = radius && centers.length
  return <svg className="absolute inset-0 size-full overflow-visible pointer-events-none" aria-label="Spline topology preview">
    <g transform={`scale(${zoom})`} fill="none">
      {preview?.original && <path d={previewPath(preview.original)} data-guide="original" stroke="#d97706" strokeWidth={3} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
      {preview?.result && <path d={previewPath(preview.result)} data-guide="result" stroke="#0891b2" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      {weld && <line x1={weld.from.x} y1={weld.from.y} x2={weld.to.x} y2={weld.to.y} data-guide="target-weld"
        stroke="#d97706" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
      {weld?.target && <circle cx={weld.target.x} cy={weld.target.y} r={5 / zoom} stroke="#0891b2" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      {!!ring && centers.map((point, i) => <circle key={i} cx={point.x} cy={point.y} r={radius} data-guide="weld-radius"
        stroke="#d97706" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />)}
    </g>
  </svg>
}
