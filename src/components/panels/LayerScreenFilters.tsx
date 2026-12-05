'use client'
import type { Layer, LayerEffects } from '@/lib/types'
import { canEditLayerEffects } from '@/lib/editor/appearance/appearanceCommands'
import ScrubInput from '@/components/inputs/ScrubInput'
import { useNumericPropertyInput } from '@/components/inputs/expressions/NumericPropertyContext'

const filters = [
  { key: 'blur', label: 'Blur (px)', fallback: 0, max: 50 },
  { key: 'brightness', label: 'Brightness (%)', fallback: 100, max: 200 },
  { key: 'contrast', label: 'Contrast (%)', fallback: 100, max: 200 },
  { key: 'saturate', label: 'Saturation (%)', fallback: 100, max: 200 },
] as const satisfies readonly { key: keyof LayerEffects; label: string; fallback: number; max: number }[]

/** Inspect legacy screen filters after they are authored or keyed. This
 * component uses the real effects.* scalar paths, separate from effect-stack
 * parameters. The layer owner supplies rendering and Undo through onChange. */
export function LayerScreenFilters({ layer, onChange, disabled }: {
  layer: Layer; onChange(layer: Layer): void; disabled?: boolean
}) {
  const context = useNumericPropertyInput('effects.blur')
  if ((!layer.effects && !filters.some(field => context?.keyedTracks?.has(`effects.${field.key}`))) || layer.type === 'audio') return null
  const editable = canEditLayerEffects(layer) && !disabled
  return <section aria-label="Screen filters" className="mt-3 space-y-2">
    <h3 className="text-xs font-semibold">Screen filters</h3>
    <div className="grid grid-cols-2 gap-2">
      {filters.map(({ key, label, fallback, max }) => <div key={key} className="min-w-0">
        <span className="block text-slate-300">{label}</span>
        <ScrubInput fieldLabel={label} propertyPath={`effects.${key}`} min={0} max={max}
          resetValue={fallback} value={layer.effects?.[key] ?? fallback}
          disabled={!editable} onChange={value => onChange({ ...layer, effects: { ...layer.effects, [key]: value } })} />
      </div>)}
    </div>
  </section>
}
