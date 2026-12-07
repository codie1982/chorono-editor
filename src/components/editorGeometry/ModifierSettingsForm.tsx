'use client'
import ScrubInput from '../inputs/ScrubInput'
import { TextInput } from '../inputs/TextInput'
import { BooleanInput } from '../inputs/BooleanInput'
import { ModifierParameterKey } from './ModifierParameterKey'
import { useNumericPropertyInput } from '../inputs/expressions/NumericPropertyContext'
import { modifierParameterChannel, modifierParameterPath } from '@/lib/modifiers/parameterAnimation'
import type { Layer } from '@/lib/types'
import type { ModifierDescriptor } from '@/lib/modifiers/types'

const inputClass = 'min-h-8 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-gray-100 focus-visible:outline focus-visible:outline-orange-300'
/** Schema-driven settings only: modifier classes own field definitions and
 * validation. The host decides whether a change updates source or a preview.
 * Asset choices and selected element IDs are supplied by the owning editor. */
export function ModifierSettingsForm({ descriptor, settings, disabled, assets, pointIds = [], segmentIds = [], contourIds = [], objectIds = [], inputObjects = [], layer, modifierId, onChange }: {
  descriptor: ModifierDescriptor; settings: Readonly<Record<string, unknown>>; disabled?: boolean
  assets: readonly { id: string; name: string; type: string }[]
  layer?: Layer; modifierId?: string
  pointIds?: readonly string[]; segmentIds?: readonly string[]; contourIds?: readonly string[]; objectIds?: readonly string[]
  inputObjects?: readonly { id: string; name: string }[]
  onChange(patch: Readonly<Record<string, unknown>>): void
}) {
  const host = useNumericPropertyInput(modifierId && descriptor.fields[0] ? modifierParameterPath(modifierId, descriptor.fields[0].key) : undefined)
  return <fieldset disabled={disabled} className="space-y-3" aria-label={`${descriptor.label} settings`}>
    {descriptor.fields.map(field => {
      const path = layer && modifierId ? modifierParameterPath(modifierId, field.key) : undefined
      const channel = layer && path ? modifierParameterChannel(layer, path) : null
      const value = settings[field.key] ?? field.animationDefault
      const pose = path && layer ? host?.poseDraft?.get(`layers.${layer.id}.${path}`) : undefined
      const label = `${descriptor.label} ${field.label}`
      const edgeScoped = Array.isArray(settings.segmentIds) && settings.segmentIds.length > 0
      if (edgeScoped && (field.kind === 'objects' || field.key === 'preserveCorners' || field.key === 'preserveEndpoints')) return null
      if (field.kind === 'segments' && !edgeScoped) return null
      if (field.kind === 'points' || field.kind === 'segments' || field.kind === 'contours' || field.kind === 'objects') {
        const targets: string[] = Array.isArray(value) ? value : []
        const selected = field.kind === 'points' ? pointIds : field.kind === 'segments' ? segmentIds : field.kind === 'objects' ? objectIds : contourIds
        return <div key={field.key} className="space-y-1.5">
          <span className="block text-gray-300">{field.label} · {targets.length ? `${targets.length} selected` : 'All eligible'}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={inputClass + ' !w-auto'} disabled={!selected.length} onClick={() => onChange({ [field.key]: [...selected] })}>Use selection</button>
            {field.kind !== 'segments' && <button type="button" className={inputClass + ' !w-auto'} disabled={!targets.length} onClick={() => onChange({ [field.key]: [] })}>All</button>}
          </div>
          {field.kind === 'objects' && <div role="group" aria-label={`${label} from stage input`} className="max-h-36 space-y-1 overflow-y-auto rounded border border-gray-700 p-2">
            {inputObjects.map(object => {
              const chosen = targets.length ? targets : inputObjects.map(item => item.id), checked = chosen.includes(object.id)
              return <BooleanInput key={object.id} label={`${descriptor.label} target ${object.name || object.id}`} value={checked}
                disabled={disabled || checked && chosen.length === 1}
                onChange={checked => onChange({ [field.key]: checked ? [...chosen, object.id] : chosen.filter(id => id !== object.id) })} />
            })}
            {!inputObjects.length && <p className="text-gray-400">This stage needs spline Objects as input.</p>}
          </div>}
        </div>
      }
      const commit = (value: string | number | boolean) => onChange({ [field.key]: value })
      const keyControl = channel && <ModifierParameterKey path={channel.path} label={label} value={channel.value} disabled={disabled || value !== channel.value} />
      if (field.kind === 'boolean') return <div key={field.key} className="flex items-center gap-1">
        <div className="min-w-0 flex-1"><BooleanInput propertyPath={channel?.path} label={label} value={!!value} disabled={disabled} onChange={commit} /></div>
        {keyControl}
      </div>
      const options = field.kind === 'asset' ? [
        { value: '', label: 'None' },
        ...(value && !assets.some(asset => asset.id === value && asset.type === field.assetType) ? [{ value: String(value), label: 'Missing clip' }] : []),
        ...assets.filter(asset => asset.type === field.assetType).map(asset => ({ value: asset.id, label: asset.name })),
      ] : field.options
      return <div key={field.key} className="space-y-1 text-gray-300">
        <span>{field.label}{field.unit ? ` (${field.unit})` : ''}</span>
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">{field.kind === 'number'
            ? <ScrubInput propertyPath={channel?.path} fieldLabel={label} value={typeof pose === 'number' ? pose : typeof value === 'number' ? value : 0}
              min={field.min} max={field.max} step={field.step} integer={field.integer} clampInput={field.clampInput}
              resetValue={typeof field.animationDefault === 'number' ? field.animationDefault : undefined} disabled={disabled || typeof pose === 'number'} onChange={commit} />
            : <TextInput propertyPath={channel?.path} fieldLabel={label} className={inputClass} value={String(value ?? '')} disabled={disabled}
              options={field.kind === 'select' || field.kind === 'asset' ? options : undefined} onChange={commit} />}
          </div>
          {keyControl}
        </div>
      </div>
    })}
    {!descriptor.fields.length && <p className="text-gray-400">This step uses the geometry from the previous row.</p>}
  </fieldset>
}
