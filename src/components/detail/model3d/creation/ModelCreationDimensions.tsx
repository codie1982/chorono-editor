import { creationDimensionGuides, type CreationDraft, type CreationStage } from '@/lib/model3d/modeling/creation/creationSource'
import { modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { projectScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'
import { formatModelLength, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { Vector3 } from 'three'

interface ScreenPoint { x: number; y: number }

/** Offset the guide in CSS pixels from a projected segment. If the segment
 * collapses along the viewing ray, show a screen-space leader so its actual
 * local-metre height is still readable from a top or bottom view. */
function offsetSegment(a: ScreenPoint, b: ScreenPoint, collapsedLength: number, side: number) {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
  if (length < 3) return {
    from: { x: a.x + side * 14, y: a.y }, to: { x: a.x + side * 14, y: a.y - collapsedLength }, nx: 1, ny: 0,
  }
  const nx = side * dy / length, ny = -side * dx / length
  const offset = (p: ScreenPoint) => ({ x: p.x + 13 * nx, y: p.y + 13 * ny })
  return { from: offset(a), to: offset(b), nx, ny }
}

/** Draw live, read-only dimensions from the active creation draft. The
 * viewport owns projection, while displayed values use the model unit setting.
 * The overlay disappears when the draft commits or cancels. */
export function ModelCreationDimensions({ draft, stage, data, camera, width, height, near, far, measurement }: {
  draft?: CreationDraft; stage: CreationStage; data: Model3DData; camera: ModelViewCamera
  width: number; height: number; near: number; far: number; measurement: ModelMeasurementSettings
}) {
  if (!draft || width < 36 || height < 30) return null
  const placement = modelScenePlacementMatrix(data)
  const project = (point: Vector3) => projectScenePoint(point.clone().applyMatrix4(placement), camera, width, height, near, far)
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
  return <svg role="group" aria-label="Creation measurements" viewBox={`0 0 ${width} ${height}`}
    className="pointer-events-none absolute inset-0 z-[7] h-full w-full">
    {creationDimensionGuides(draft, stage).map(guide => {
      const a = project(guide.from), b = project(guide.to)
      if (!a || !b) return null
      const side = guide.label === 'L' ? -1 : 1
      const { from, to, nx, ny } = offsetSegment(a, b, clamp(guide.metres * data.scale / a.metresPerPixel, 14, 70), side)
      const text = `${guide.label} ${formatModelLength(guide.metres, measurement)}`, labelWidth = Math.min(width - 8, 12 + text.length * 7)
      const labelX = clamp((from.x + to.x) / 2 + 10 * nx, labelWidth / 2 + 4, width - labelWidth / 2 - 4)
      const labelY = clamp((from.y + to.y) / 2 + 10 * ny, 14, height - 14)
      return <g key={guide.label} data-creation-measurement={guide.label} stroke="#a5f3fc" strokeWidth="1" fill="none">
        <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
        {[from, to].map((p, index) => <line key={index} x1={p.x - nx * 4} y1={p.y - ny * 4} x2={p.x + nx * 4} y2={p.y + ny * 4} />)}
        <rect x={labelX - labelWidth / 2} y={labelY - 10} rx="4" width={labelWidth} height="20" fill="#0b1220" stroke="#155e75" />
        <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="central" className="font-mono" fontSize="11" fill="#e0f2fe" stroke="none">{text}</text>
      </g>
    })}
  </svg>
}
