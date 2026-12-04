'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import type { ModifierGeometry } from '@/lib/modifiers'

/** Edit one parametric source in its own units and publish complete changes
 * through the stack's source command. Converted point overrides stay owned
 * by their existing stages. Compound sources keep their imported geometry. */
export function ModifierSourceSettings({ source, disabled, onChange }: {
  source: ModifierGeometry; disabled?: boolean; onChange(source: ModifierGeometry): void
}) {
  if (source.kind !== 'shape' || source.sources.length !== 1 || source.sources[0].type !== 'shape') return null
  const shape = source.sources[0]
  const update = (patch: Partial<typeof shape>) => onChange({ ...source, sources: [{ ...shape, ...patch }] })
  const size = shape.size ?? { width: 100, height: 100 }
  return <div className="grid grid-cols-2 gap-2">
    {(['width', 'height'] as const).map(axis => {
      const label = axis === 'width' ? 'Width' : 'Height'
      return <div key={axis} className="space-y-1">{label} (px)
        <ScrubInput fieldLabel={`Modifier source ${label}`} min={.01} value={size[axis]} disabled={disabled}
          onChange={value => update({ size: { ...size, [axis]: value } })} />
      </div>
    })}
    {(shape.shapeKind ?? shape.shape ?? 'rect') === 'rect' && <div className="space-y-1">Corner radius
      <ScrubInput fieldLabel="Modifier source Corner radius" min={0} value={shape.cornerRadius ?? 0} disabled={disabled}
        onChange={cornerRadius => update({ cornerRadius })} />
    </div>}
    {Object.entries(shape.shapeParams ?? {}).map(([key, value]) => typeof value === 'number' && <div key={key} className="space-y-1">{key}
      <ScrubInput fieldLabel={`Modifier source ${key}`} value={value} disabled={disabled}
        onChange={number => { if (shape.shapeParams) update({ shapeParams: { ...shape.shapeParams, [key]: number } }) }} />
    </div>)}
  </div>
}
