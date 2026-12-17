'use client'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { circleDisplay, circleLabels, linePurpose, type LinePurpose, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'

/** Edit the annotation purpose in place. Geometric references and old kinds
 * remain unchanged when switching labels or finite/infinite guide behavior. */
export function AnnotationControls({ helper, disabled, onChange }: {
  helper: ViewportHelper; disabled: boolean; onChange(helper: ViewportHelper): void
}) {
  if (helper.kind === 'distance' || helper.kind === 'guideLine') return <label className="grid gap-1">
    Line purpose
    <SelectControl disabled={disabled} value={linePurpose(helper)}
      onChange={event => onChange({ ...helper, linePurpose: event.target.value as LinePurpose })}>
      <option value="measurement">Measurement</option>
      <option value="guide">Finite guide line</option>
      <option value="construction">Infinite construction line</option>
    </SelectControl>
  </label>
  if (!['circle', 'radius', 'diameter'].includes(helper.kind)) return null
  const values = circleDisplay(helper)
  return <fieldset className="grid gap-1" disabled={disabled}>
    <legend>Show</legend>
    {circleLabels.map(key => <label key={key} className="flex min-h-6 items-center gap-2 capitalize">
      <CheckboxControl checked={values[key]} onChange={() => onChange({ ...helper, circleLabels: { ...values, [key]: !values[key] } })} />
      {key === 'center' ? 'Center point' : key}
    </label>)}
  </fieldset>
}
