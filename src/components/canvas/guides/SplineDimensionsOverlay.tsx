'use client'

import type { Layer } from '@/lib/types'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import { pixelsPerUnit, type ViewportCalibration } from '@/lib/geometry/guides/ViewportMeasurement'
import { modifierOutputReadOnly } from '@/lib/modifiers'
import { splineDimensions, type SplineDimensionValue } from '@/lib/editor/spline/splineDimensions'
import ScrubInput from '@/components/inputs/ScrubInput'

const labels = { radius: 'Radius', width: 'Width', height: 'Height', segmentLength: 'Segment length' }

/** Show editable calibrated values next to the real source geometry. The
 * host commits each change through the shared guarded spline command. */
export function SplineDimensionsOverlay({ layer, world, zoom, calibration, pointIds, onChange }: {
  layer: Layer; world: Matrix2D; zoom: number; calibration: ViewportCalibration;
  pointIds: readonly string[]; onChange(input: SplineDimensionValue): void
}) {
  const spline = layer.spline
  if (!spline || layer.locked || layer.frozen || layer.instanceOf || modifierOutputReadOnly(layer)) return null
  const scale = pixelsPerUnit(calibration), unit = calibration.unit
  const selected = new Set(pointIds)
  const segment = selected.size === 2 ? Object.values(spline.segments).find(value =>
    selected.has(value.fromPointId) && selected.has(value.toPointId)) : undefined
  const info = splineDimensions(spline, world, segment?.id)
  if (!info || info.ids.some(id => spline.points[id]?.locked)) return null
  const { bounds } = info
  const position = world.applyToPoint({ x: bounds.x, y: bounds.y + bounds.height })
  const fields = Object.entries(info.values) as [SplineDimensionValue['dimension'], number][]
  return <div data-viewport-cursor-block role="group" aria-label="Spline dimensions"
    className="pointer-events-auto absolute z-40 flex gap-2 rounded border border-amber-700 bg-slate-950/95 p-1.5 text-[11px] text-amber-200"
    style={{ left: position.x * zoom, top: position.y * zoom + 15 }}
    onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    {fields.filter(([, length]) => Number.isFinite(length) && length > 1e-6).map(([dimension, length]) =>
      <div key={dimension} className="w-24">
        {labels[dimension]} ({unit})<ScrubInput fieldLabel={`Spline ${labels[dimension].toLowerCase()} (${unit})`}
          min={0.001} max={1e6} step={0.01} value={Number((length / scale).toFixed(4))}
          onChange={value => onChange({ dimension, segmentId: segment?.id, value, unit })} />
      </div>)}
  </div>
}
