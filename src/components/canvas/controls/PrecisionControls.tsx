'use client'
import type { SnapSettingsHook } from '@/app/hooks/useSnapSettings'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { geometryLabels, type GeometryKind } from '@/lib/snap/geometryTargets'
import { basicPrecision, geometryKinds, snapProfiles, type SnapProfile, type SnapPrecision } from '@/lib/snap/SnapPreferences'

const families: { label: string; keys: GeometryKind[] }[] = [
  { label: 'Object', keys: ['endpoint', 'midpoint', 'center', 'pivot', 'corner', 'quadrant', 'nearest'] },
  { label: 'Construction', keys: ['intersection', 'tangent', 'perpendicular', 'parallel', 'extension', 'apparent', 'normal', 'concentric', 'bisector'] },
  { label: 'Path & spline', keys: ['anchor', 'handle', 'percentage'] },
]

/** Advanced target families use the same owning settings hook in Settings
 * and the viewport. One-shot and layer scope belong to the active canvas. */
export function PrecisionControls({ snap, layers }: {
  snap: SnapSettingsHook; layers?: readonly { id: string; name?: string }[]
}) {
  const current = snap.settings.precision ?? basicPrecision
  const row = 'flex min-h-7 items-center gap-2'
  return <section className="grid min-w-0 gap-2 text-xs text-slate-200" aria-label="Precision targets">
    <label className={row}>Profile
      <SelectControl className="flex-1" value={current.profile} onChange={event => snap.setProfile(event.target.value as SnapProfile)}>
        {snapProfiles.map(name => <option key={name}>{name}</option>)}
      </SelectControl>
    </label>
    <fieldset className="grid min-w-0 gap-1" disabled={!snap.settings.enabled}>
      {families.map(family => <details key={family.label} className="border-t border-gray-700">
        <summary className="cursor-pointer py-2 focus-visible:outline focus-visible:outline-sky-300">
          {family.label} · {family.keys.filter(key => current.geometry.includes(key)).length}/{family.keys.length}
        </summary>
        <div className="grid grid-cols-2 gap-x-2">
          {family.keys.map(key => <label key={key} className={row}>
            <CheckboxControl checked={current.geometry.includes(key)} onChange={event => snap.setPrecision({
              geometry: event.target.checked ? [...current.geometry, key] : current.geometry.filter(id => id !== key),
            })} />{geometryLabels[key]}
          </label>)}
        </div>
        {family.label === 'Path & spline' && <div className={row}>Path length (%)
          <ScrubInput fieldLabel="Path length (%)" min={0} max={100} step={1} resetValue={50} value={current.fraction * 100}
            onChange={value => snap.setPrecision({ fraction: value / 100 })} /></div>}
      </details>)}
      <label className={row}><CheckboxControl checked={current.locked} onChange={event => snap.setPrecision({ locked: event.target.checked })} />Include locked targets</label>
      <label className={row}><CheckboxControl checked={current.spacing} onChange={event => snap.setPrecision({ spacing: event.target.checked })} />Equal spacing, size and symmetry</label>
      <label className={row}>Priority
        <SelectControl className="flex-1" value={current.priority}
          onChange={event => snap.setPrecision({ priority: event.target.value as SnapPrecision['priority'] })}>
          <option value="nearest">Nearest</option><option value="geometry">Construction first</option><option value="anchors">Anchors first</option>
        </SelectControl>
      </label>
      {layers && <>
        <label className={row}>Scope<SelectControl className="flex-1" value={snap.scopeLayerId ?? ''}
          onChange={event => snap.setScopeLayerId(event.target.value || undefined)}>
          <option value="">Entire scene</option>{layers.map(layer => <option key={layer.id} value={layer.id}>{layer.name || layer.id}</option>)}
        </SelectControl></label>
        <label className={row}>Next gesture<SelectControl className="flex-1" value={snap.single ?? ''}
          onChange={event => snap.setSingle((event.target.value || undefined) as GeometryKind | undefined)}>
          <option value="">Current profile</option>{geometryKinds.map(key => <option value={key} key={key}>{geometryLabels[key]}</option>)}
        </SelectControl></label>
        <p className="text-[11px] text-slate-400">F8 toggles Snap · Hold F9 to bypass · [ ] cycle nearby targets. Start a line to acquire tangent or perpendicular contacts.</p>
      </>}
    </fieldset>
  </section>
}
