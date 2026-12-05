import ScrubInput from '../inputs/ScrubInput'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { ComponentLayout } from '@/lib/geometry/componentLayout'
import { EditIconButton } from './EditIconButton'
import { GeometryEditGlyph } from './GeometryEditGlyph'

const layoutActions = [
  { id: 'alignX', label: 'Align X', minimum: 2 },
  { id: 'alignY', label: 'Align Y', minimum: 2 },
  { id: 'distributeX', label: 'Distribute X', minimum: 3 },
  { id: 'distributeY', label: 'Distribute Y', minimum: 3 },
] as const

export interface EditPivotProps {
  pivot?: Vec2 | null
  setPivot?(point: Vec2 | null): void
}

/** Shared Mesh/Spline controls. Pivot lives in transient host state in local
 * pixels; inputs show the active frame and never write layer transform data. */
export function ComponentLayoutControls({
  count,
  frame,
  center,
  pivot,
  setPivot,
  apply,
  disabled,
}: EditPivotProps & {
  count: number
  frame: Matrix2D
  center: Vec2
  apply(action: ComponentLayout): void
  disabled?: boolean
}) {
  const point = frame.applyToPoint(pivot ?? center)
  return (
    <fieldset disabled={disabled || Math.abs(frame.determinant()) < 1e-9} className="space-y-2 rounded border border-gray-700 p-2">
      <legend>Align and distribute</legend>
      <div className="flex flex-wrap gap-1">
        {layoutActions.map(({ id, label, minimum }) => (
          <EditIconButton key={id} label={label} hint={count < minimum ? `Select at least ${minimum} components.` : undefined}
            disabled={count < minimum} icon={<GeometryEditGlyph name={id} />} onClick={() => apply(id)} />
        ))}
      </div>
      {setPivot && (
        <div className="flex flex-wrap items-center gap-2">
          Edit pivot{' '}
          {(['x', 'y'] as const).map((axis) => (
            <label key={axis}>
              {axis.toUpperCase()}{' '}
              <ScrubInput fieldLabel={'Edit pivot ' + axis} value={+point[axis].toFixed(5)}
                disabled={disabled || Math.abs(frame.determinant()) < 1e-9}
                onChange={value => setPivot(frame.invert().applyToPoint({ ...point, [axis]: value }))} />
            </label>
          ))}
          <EditIconButton label="Reset pivot" icon={<GeometryEditGlyph name="resetPivot" />}
            disabled={!pivot} onClick={() => setPivot(null)} />
        </div>
      )}
    </fieldset>
  )
}
