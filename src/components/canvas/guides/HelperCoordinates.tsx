'use client'
import ScrubInput from '@/components/inputs/ScrubInput'
import { pixelsPerUnit, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import type { HelperSelection } from './HelperSelection'

/** Shared origin controls in the active display units. Translation preserves relative offsets. */
export function HelperCoordinates({ state, helper, disabled }: { state: HelperSelection; helper: ViewportHelper; disabled: boolean }) {
  const scale = pixelsPerUnit(state.calibration)
  const index = state.helpers.indexOf(helper)
  const origin = helper.points[0]
  return <div className="grid grid-cols-2 gap-2">
    {(['x', 'y'] as const).map(axis => <div key={helper.id + axis}>{axis.toUpperCase()} ({state.calibration.unit})
      <ScrubInput fieldLabel={'Helper ' + (index + 1) + ' ' + axis.toUpperCase()} value={origin[axis] / scale}
        disabled={disabled} onChange={value => {
          const shift = value * scale - origin[axis]
          state.update(helper.id, { points: helper.points.map(p => ({ ...p, [axis]: p[axis] + shift })) })
        }} />
    </div>)}
  </div>
}
