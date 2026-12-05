'use client'
import { SplineAutoCloseControl } from './SplineAutoCloseControl'
import type { SplinePrimitiveKind } from '@/lib/types/spline'
import { splineContinuation } from '@/lib/spline'
import type { SplinePathData } from '@/lib/types/spline'
import type { SplineEditController } from './useSplineEditSelection'
import { SplineActionButton } from './tools/SplineActionButton'

/** Explicit append/continue intents; an ordinary Add outside edit creates a
 * separate layer. Continue requires one selected open endpoint. Auto Close is
 * an editor preference independent from the layer's Fill/Stroke and topology. */
export function SplineDrawingControls({ data, controller, autoClose, onAutoClose, onDraw, disabled, drawingLine = false }: {
  drawingLine?: boolean
  data: SplinePathData; controller: SplineEditController; autoClose: boolean; onAutoClose(value: boolean): void
  onDraw(kind: SplinePrimitiveKind, endpointId?: string): void; disabled?: boolean
}) {
  const endpoint = controller.mode === 'point' && controller.ids.length === 1 ? splineContinuation(data, controller.ids[0]) : null
  if (drawingLine) return null
  return <fieldset disabled={disabled} className="border-t border-gray-700 pt-2">
    <legend className="pt-2">Draw geometry</legend>
    <div className="flex flex-wrap items-center gap-2">
      <SplineActionButton label="Draw Line" glyph="draw" run={() => onDraw('line')} />
      {endpoint && <SplineActionButton label="Continue selected endpoint" glyph="extend" run={() => onDraw('line', endpoint.pointId)} />}
      <SplineAutoCloseControl checked={autoClose} onChange={onAutoClose} />
    </div>
  </fieldset>
}
