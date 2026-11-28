import { modelArrayFields } from '@/lib/model3d/modeling/object-tools/modelArrayPattern'
import type { ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelModifierFields } from './ModelModifierFields'

/** One parameter inspector shared by native Object Array and M02. Shows only
 * the active pattern's fields while retaining other pattern settings in source;
 * metre/display conversion remains with the ordinary modifier field renderer. */
export function ModelArrayFields({ settings, measure, onChange }: { settings: Readonly<Record<string, unknown>>; measure: ModelMeasurementSettings; onChange(patch: Readonly<Record<string, unknown>>): void }) {
  const fields = modelArrayFields.filter(field => ['pattern', 'count'].includes(field.key) || (settings.pattern === 'linear'
    ? field.key === 'mode' || field.key.startsWith('step') : field.key !== 'mode' && !field.key.startsWith('step')))
  return <ModelModifierFields descriptor={{ type: 'array', label: 'Array', category: 'Modeling', fields, addable: true }} settings={settings} measure={measure} onChange={onChange} />
}
