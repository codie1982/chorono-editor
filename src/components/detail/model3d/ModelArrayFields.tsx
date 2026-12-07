import { modelArrayFields } from '@/lib/model3d/modeling/object-tools/modelArrayPattern'
import { modelObjectGridFields, type ModelObjectGrid } from '@/lib/model3d/modeling/object-tools/modelObjectGrid'
import type { ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelModifierFields } from './ModelModifierFields'

const objectPattern = { ...modelArrayFields[0], options: [...modelArrayFields[0].options, { value: 'grid', label: 'Grid' }] }

/** Reserve space for the other two grid axes when changing one axis. */
function limitGridAxis(settings: Readonly<Record<string, unknown>>, axis: 'columns' | 'rows' | 'levels', countLimit: number): number {
  const { columns, rows, levels } = settings as ModelObjectGrid
  const otherAxes = Object.entries({ columns, rows, levels }).filter(([key]) => key !== axis)
  return Math.max(1, Math.floor(countLimit / otherAxes.reduce((product, [, count]) => product * count, 1)))
}

/** Use the same unit-aware fields for M02, Array and Line Clone. Object Array
 * adds grid dimensions; Line Clone displays new copies and keeps source index0. */
export function ModelArrayFields({ settings, measure, profile, countLimit, onChange, part }: {
  settings: Readonly<Record<string, unknown>>; measure: ModelMeasurementSettings; profile?: 'array' | 'line'; countLimit?: number; part?: 'pattern' | 'placement'
  onChange(patch: Readonly<Record<string, unknown>>): void
}) {
  const isLine = profile === 'line'
  const gridFields = modelObjectGridFields.map(field =>
    'max' in field && countLimit !== undefined
      ? { ...field, max: Math.min(field.max, limitGridAxis(settings, field.key, countLimit)) }
      : field)
  const fields = settings.pattern === 'grid' ? [objectPattern, ...gridFields] :
    modelArrayFields.filter(field => ['pattern', 'count'].includes(field.key) || (settings.pattern === 'linear'
      ? field.key === 'mode' || field.key.startsWith('step') : field.key !== 'mode' && !field.key.startsWith('step')))
      .filter(field => !isLine || field.key !== 'pattern')
      .map(field => {
        if (field.key === 'pattern' && profile === 'array') return objectPattern
        if (field.key === 'count' && 'max' in field) {
          const max = Math.min(field.max, countLimit ?? field.max)
          return isLine ? { ...field, label: 'Number of clones', max: Math.max(1, max - 1) } : { ...field, max }
        }
        if (!isLine) return field
        return field.key.startsWith('step') && settings.mode === 'total' ? { ...field, label: field.label.replace('Step', 'Span') } : field
      })
  return <ModelModifierFields descriptor={{ type: 'array', label: 'Array', category: 'Modeling', addable: true,
      fields: part ? fields.filter(field => ['pattern', 'count'].includes(field.key) === (part === 'pattern')) : fields }}
    settings={isLine ? { ...settings, count: Number(settings.count) - 1 } : settings} measure={measure}
    onChange={patch => onChange(isLine && typeof patch.count === 'number' ? { ...patch, count: patch.count + 1 } : patch)} />
}
