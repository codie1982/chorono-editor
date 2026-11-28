import { modelArrayFields } from '@/lib/model3d/modeling/object-tools/modelArrayPattern'
import { modelObjectGridFields } from '@/lib/model3d/modeling/object-tools/modelObjectGrid'
import type { ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelModifierFields } from './ModelModifierFields'

const objectPattern = { ...modelArrayFields[0], options: [...modelArrayFields[0].options, { value: 'grid', label: 'Grid' }] }

/** Use the same unit-aware fields for M02, Array and Line Clone. Object Array
 * adds grid dimensions; Line Clone displays new copies and keeps source index0. */
export function ModelArrayFields({ settings, measure, profile, onChange }: {
  settings: Readonly<Record<string, unknown>>; measure: ModelMeasurementSettings; profile?: 'array' | 'line'
  onChange(patch: Readonly<Record<string, unknown>>): void
}) {
  const isLine = profile === 'line'
  const fields = settings.pattern === 'grid' ? [objectPattern, ...modelObjectGridFields] :
    modelArrayFields.filter(field => ['pattern', 'count'].includes(field.key) || (settings.pattern === 'linear'
      ? field.key === 'mode' || field.key.startsWith('step') : field.key !== 'mode' && !field.key.startsWith('step')))
      .filter(field => !isLine || field.key !== 'pattern')
      .map(field => {
        if (field.key === 'pattern' && profile === 'array') return objectPattern
        if (!isLine) return field
        if (field.key === 'count') return { ...field, label: 'Number of clones', max: 15 }
        return field.key.startsWith('step') && settings.mode === 'total' ? { ...field, label: field.label.replace('Step', 'Span') } : field
      })
  return <ModelModifierFields descriptor={{ type: 'array', label: 'Array', category: 'Modeling', fields, addable: true }}
    settings={isLine ? { ...settings, count: Number(settings.count) - 1 } : settings} measure={measure}
    onChange={patch => onChange(isLine && typeof patch.count === 'number' ? { ...patch, count: patch.count + 1 } : patch)} />
}
