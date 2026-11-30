import type { ModifierDescriptor } from '@/lib/modifiers/types'
import { fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelNumber } from './ModelNumber'

/** Plain scalar/choice controls from installed modifier descriptors. The
 * owning preview lease handles Commit/Cancel and errors. Metre values convert
 * once at the UI boundary; source settings retain their declared units. */
export function ModelModifierFields({ descriptor, settings, measure, onChange }: {
  descriptor: ModifierDescriptor; settings: Readonly<Record<string, unknown>>; measure: ModelMeasurementSettings; onChange(patch: Readonly<Record<string, unknown>>): void
}) {
  return <>{descriptor.fields.map(field => {
    const metre = field.unit === 'm', label = `${field.label}${metre ? ` (${measure.unit})` : field.unit ? ` (${field.unit})` : ''}`
    if (field.kind === 'number') return <ModelNumber key={field.key} label={label} value={metre ? fromModelMeters(settings[field.key] as number, measure) : settings[field.key] as number}
      step={metre && field.step ? fromModelMeters(field.step, measure) : field.step} onChange={value => onChange({ [field.key]: metre ? toModelMeters(value, measure) : value })} />
    if (field.kind === 'boolean') return <label key={field.key} className="flex items-center gap-2"><input type="checkbox" checked={settings[field.key] as boolean} onChange={event => onChange({ [field.key]: event.target.checked })} />{label}</label>
    if (field.kind === 'select') return <label key={field.key} className="flex items-center justify-between gap-2">{label}<select aria-label={label} value={settings[field.key] as string}
      className="min-h-7 rounded border border-slate-600 bg-slate-800 px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300" onChange={event => onChange({ [field.key]: event.target.value })}>
      {field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    return null
  })}</>
}
