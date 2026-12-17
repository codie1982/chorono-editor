// ── Schema-Driven Properties Panel ────────────────────────────────────────────
//
// Renders ALL PropertyGroups returned by a layer's LayerDefinition. Replaces
// hand-written JSX for any layer type that doesn't need a fully custom UI.
//
// New layer types get a working inspector automatically — they just need to
// publish a definition with getPropertyGroups().
//
// Specialised UIs (Bezier anchor list, Plugin Effects, Masks, Follow Path)
// remain hand-written in PropertiesPanel.tsx — they're not generically
// schema-able.

'use client'
import { useState, type ReactNode } from 'react'
import { modelInstanceInputGroup } from '@/lib/model3d/content/modelInstanceInputs'
import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import type { ChronoScene } from '@/lib/types'
import { modelClipReadOnlyReason } from '@/lib/model3d/animation/modelClipOwnership'
import type { Layer } from '@/lib/types'
import type { PropertySchema, PropertyGroup } from '@/lib/registry'
import { layerRegistry } from '@/lib/registry'
import ScrubInput from '@/components/inputs/ScrubInput'
import { BooleanInput } from '@/components/inputs/BooleanInput'
import { TextInput } from '@/components/inputs/TextInput'
import { NumericPropertyScope } from '@/components/inputs/expressions/NumericPropertyContext'
import { readPropertyPath } from '@/lib/scene/properties/readPropertyPath'
import { writePropertyPath } from '@/lib/scene/properties/writePropertyPath'
import ColorInput from '@/components/inputs/ColorInput'
import GradientInput from '@/components/inputs/GradientInput'
import type { GradientFill } from '@/lib/types'

type NumericControl = (schema: PropertySchema, value: number, onChange: (next: number) => void) => ReactNode

interface Props {
  layer: Layer
  scene?: ChronoScene
  onLayerChange: (layer: Layer) => void
  numericControl?: NumericControl
  /**
   * Optional filter — return false to skip a section. Used by PropertiesPanel
   * to hide groups that already have a hand-written equivalent (Transform,
   * Appearance, Shape, etc. for richly-customised layer types).
   */
  filterGroup?: (group: PropertyGroup) => boolean
  /** Optional capability-owned projection of the same authoritative schemas. */
  groups?: readonly PropertyGroup[]
  /** Read-only driver/ownership explanation; literal controls cannot bypass it. */
  disabledReason?: (schema: PropertySchema) => string | null
}

/** Render registered source schemas. Numeric fields retain their explicit source
 * path for formula commands; literal changes use the shared immutable writer.
 * No source is mutated or expression evaluated by rendering the inspector. */
export default function SchemaPanel({ layer, onLayerChange, filterGroup, groups: suppliedGroups, disabledReason, numericControl, scene }: Props) {
  const readOnlyReason = (schema: PropertySchema) => disabledReason?.(schema) ?? modelClipReadOnlyReason(layer, schema.path)
  const def = layerRegistry.findForLayer(layer)
  if (!def?.getPropertyGroups && !suppliedGroups) return null
  const groups = layer.type === 'model3d' && layer.instanceOf && scene ? [modelInstanceInputGroup(layer, resolveInstanceLayer(layer, scene.layers)?.model3d)] : suppliedGroups ?? def!.getPropertyGroups(layer)

  return (
    <>
      {groups.map((group) => {
        if (filterGroup && !filterGroup(group)) return null
        if (group.showWhen && !group.showWhen(layer)) return null
        const visible = group.schemas.filter(s => !s.showWhen || s.showWhen(layer))
        if (visible.length === 0) return null

        return (
          <div key={group.title} className="flex flex-col gap-2">
            <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest pt-1 border-t border-gray-700">
              {group.title}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {visible.map(schema => (
                <fieldset key={schema.id} aria-label={schema.label} disabled={!!readOnlyReason(schema)} className={`min-w-0 ${schema.fullWidth ? 'col-span-2' : ''}`}>
                  <SchemaField
                    schema={schema}
                    numericControl={numericControl}
                    value={readPropertyPath(layer, schema.path) ?? schema.defaultValue}
                    onChange={(v) => { if (!readOnlyReason(schema)) onLayerChange(def?.applyPropertyChange
                      ? def.applyPropertyChange(layer, schema.path, v)
                      : writePropertyPath(layer, schema.path, v, true)) }}
                  />
                  {readOnlyReason(schema) && <p className="text-xs text-amber-200 mt-1">{readOnlyReason(schema)}</p>}
                </fieldset>
              ))}
            </div>
          </div>
        )
      })}
    </>
  )
}

// ── Generic field renderer ────────────────────────────────────────────────────

interface FieldProps {
  schema:    PropertySchema
  value:     unknown
  onChange:  (v: unknown) => void
  numericControl?: NumericControl
}

/** Adapt a typed schema field to its existing control. Numeric ranges and units
 * remain source values (no implicit percent/angle conversion). */
function SchemaField({ schema, value, numericControl, onChange }: FieldProps) {
  const [error, setError] = useState<string | null>(null)
  const commit = (nextValue: unknown) => {
    try {
      onChange(nextValue)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The value could not be applied')
    }
  }
  const customNumber = numericControl && (schema.valueType === 'number' || schema.valueType === 'angle' || schema.valueType === 'percent')
    ? numericControl(schema, Number(value ?? 0), commit) : undefined
  if (customNumber) return <div className="space-y-1">
    <span className="block text-[10px] uppercase tracking-wide text-gray-400">{schema.label}</span>
    {customNumber}
    {error && <p role="alert" className="text-[10px] leading-snug text-red-400">{error}</p>}
  </div>
  // Booleans: render with a horizontal label so they sit nicely in a 2-col grid
  if (schema.valueType === 'boolean') {
    return (
      <div className="flex flex-col gap-0.5">
        <BooleanInput propertyPath={schema.path} label={schema.label} help={schema.help} value={!!value} onChange={commit} />
        {error && <p role="alert" className="text-[10px] leading-snug text-red-400">{error}</p>}
      </div>
    )
  }

  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-[10px] text-gray-500 uppercase tracking-wide">
        {schema.label}
        {(schema.valueType === 'angle')   && <span className="text-gray-600"> °</span>}
        {(schema.valueType === 'percent') && <span className="text-gray-600"> %</span>}
      </span>

      {schema.valueType === 'color' && (
        <ColorInput
          propertyPath={schema.path}
          fieldLabel={schema.label}
          value={String(value ?? '#000000')}
          onChange={commit}
        />
      )}

      {schema.valueType === 'gradient' && (
        <GradientInput path={schema.path}
          value={(value as GradientFill | undefined)}
          onChange={commit}
        />
      )}

      {schema.valueType === 'select' && (
        <TextInput propertyPath={schema.path} fieldLabel={schema.label} value={String(value ?? '')} onChange={commit} options={schema.options} />
      )}

      {schema.valueType === 'string' && (
        <TextInput propertyPath={schema.path} fieldLabel={schema.label} value={String(value ?? '')} onChange={commit} />
      )}

      {(schema.valueType === 'number' || schema.valueType === 'angle' || schema.valueType === 'percent') && (
        <NumericPropertyScope path={schema.path} label={schema.label}><ScrubInput
          value={Number(value ?? 0)}
          min={schema.min}
          max={schema.max}
          step={schema.step ?? 1} integer={schema.integer}
          resetValue={typeof schema.defaultValue === 'number' ? schema.defaultValue : undefined}
          onChange={commit}
          onValidDraft={() => setError(null)}
        /></NumericPropertyScope>
      )}
      {error
        ? <p role="alert" className="text-[10px] leading-snug text-red-400">{error}</p>
        : schema.help && <p className="text-[10px] leading-snug text-gray-500">{schema.help}</p>}
    </label>
  )
}
