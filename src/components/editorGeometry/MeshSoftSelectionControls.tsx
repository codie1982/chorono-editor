'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import { meshSoftInfluence, type MeshSoftSelection } from '@/lib/geometry/selection/softSelection'
import { EditIconButton } from './EditIconButton'
import { GeometryEditGlyph } from './GeometryEditGlyph'

export interface SoftSelectionDisplayUnits { label: string; scale: number; defaultFalloff: number; min: number; step: number }
const pixelUnits: SoftSelectionDisplayUnits = { label: 'px', scale: 1, defaultFalloff: 40, min: .01, step: 1 }

/** Both mesh editors plot and edit the actual transform falloff curve. The
 * adapter converts only the radius shown in this panel and owns no settings. */
export function MeshSoftSelectionControls({ settings, onChange, disabled, units = pixelUnits }: {
  settings: MeshSoftSelection; onChange(value: MeshSoftSelection): void; disabled?: boolean; units?: SoftSelectionDisplayUnits
}) {
  const update = (patch: Partial<MeshSoftSelection>) => onChange({ ...settings, ...patch })
  const label = `Falloff (${units.label})`, falloff = Number((settings.falloff * units.scale).toPrecision(12))
  return <section className="space-y-2" aria-label="Mesh Soft Selection">
    <div className="flex items-center gap-2">
      <EditIconButton label="Soft Selection" aria-pressed={settings.enabled} icon={<GeometryEditGlyph name="soft" />}
        disabled={disabled} onClick={() => update({ enabled: !settings.enabled })} />
      <h3 className="font-semibold">Soft Selection</h3>
    </div>
    {settings.enabled && <>
      <SoftSelectionCurve settings={settings} falloff={falloff} unit={units.label === 'px' ? 'pixels' : units.label} />
      <div className="grid grid-cols-3 gap-2">
        <label>{label}<ScrubInput value={falloff} fieldLabel={`Soft Selection ${label}`} min={units.min} step={units.step}
          resetValue={units.defaultFalloff} onChange={value => update({ falloff: value / units.scale })} disabled={disabled} /></label>
        <label>Pinch<ScrubInput value={settings.pinch} fieldLabel="Soft Selection Pinch" min={-1} max={1} step={.05} resetValue={0}
          onChange={pinch => update({ pinch })} disabled={disabled} /></label>
        <label>Bubble<ScrubInput value={settings.bubble} fieldLabel="Soft Selection Bubble" min={-1} max={1} step={.05} resetValue={0}
          onChange={bubble => update({ bubble })} disabled={disabled} /></label>
      </div>
    </>}
  </section>
}

/** Plot the symmetric curve evaluated in both mesh transform pipelines. */
function SoftSelectionCurve({ settings, falloff, unit }: { settings: MeshSoftSelection; falloff: number; unit: string }) {
  const points = Array.from({ length: 49 }, (_, i) => `${4 + i * 4},${41 - 36 * meshSoftInfluence(Math.abs(i - 24) / 24, settings)}`).join(' ')
  return <svg role="img" aria-label={`Soft Selection falls to zero at ${falloff} ${unit}`} viewBox="0 0 200 45"
    preserveAspectRatio="none" className="h-14 w-full rounded border border-gray-700 bg-gray-950">
    <path d="M4 41h192m-96 0V5" fill="none" stroke="currentColor" opacity=".3" strokeDasharray="3 2" />
    <polyline points={points} fill="none" stroke="#7dd3fc" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
  </svg>
}
