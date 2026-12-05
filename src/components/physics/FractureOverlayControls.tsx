import type { RigidBakeRecord } from '@/lib/types/physics'
import { PhysicsFieldset as Fieldset, PhysicsInlineNotice as InlineNotice, inputClass, labelClass, toggleRowClass } from './PhysicsFormControls'
import type { PhysicsViewportOverlaySettings } from './PhysicsViewportOverlayState'

/**
 * Controls editor-only diagnostics for one applied fracture bake.
 *
 * The master switch is opt-in and every setting stays outside scene/history.
 * Text status accompanies colour, controls retain a 44 px target and missing
 * records explain recovery instead of silently selecting unrelated output.
 */
export function FractureOverlayControls({ records, settings, onChange, applied = false }: {
  readonly records: readonly RigidBakeRecord[]
  readonly settings: PhysicsViewportOverlaySettings
  readonly onChange: (settings: PhysicsViewportOverlaySettings) => void
  readonly applied?: boolean
}) {
  const recordIds = new Set(records.map(record => record.id))
  const effectiveRecordId = settings.recordId && recordIds.has(settings.recordId)
    ? settings.recordId
    : records.at(-1)?.id ?? null
  const enabled = settings.enabled && (!applied || (!!settings.recordId && recordIds.has(settings.recordId)))
  const activeCount = [settings.fragments, settings.colliders, settings.centroids, settings.triangles, settings.bonds,
    settings.clusterColors,
    settings.topologyEvent, settings.colliderDelta]
    .filter(Boolean).length
  const patch = (next: Partial<PhysicsViewportOverlaySettings>) => onChange({
    ...settings,
    recordId: effectiveRecordId,
    ...next,
  })

  return <div className="mt-3">
    <Fieldset title="Canvas diagnostics">
      {!records.length ? <InlineNotice>Apply a Voronoi fracture bake to inspect fragment, collider, centroid and triangle geometry on Canvas.</InlineNotice>
        : <>
          <label className={labelClass}>Applied fracture bake
            <select aria-label="Fracture overlay bake" value={effectiveRecordId ?? ''}
              onChange={event => patch({ recordId: event.target.value, ...(applied ? { selectedBondId: null } : {}) })} className={inputClass}>
              {records.map(record => <option key={record.id} value={record.id}>{record.id}</option>)}
            </select>
          </label>
          <label className={toggleRowClass}>
            <input type="checkbox" aria-label={applied ? 'Show on Canvas' : undefined} checked={enabled} onChange={event => patch({
              enabled: event.target.checked, ...(applied ? { selectedBondId: null } : {}),
            })}
              className="size-4 accent-blue-500" />
            <span><span className="block text-gray-200">Show on Canvas</span>
              <span className="block text-[9px] text-gray-500">{enabled ? `On · ${activeCount} diagnostics` : 'Off · editor-only'}</span></span>
          </label>
          <div className="grid grid-cols-2 gap-2" aria-label="Fracture canvas diagnostics">
            <OverlayToggle label="Fragments" checked={settings.fragments} disabled={!enabled}
              onChange={checked => patch({ fragments: checked })} />
            <OverlayToggle label="Colliders" checked={settings.colliders} disabled={!enabled}
              onChange={checked => patch({ colliders: checked })} />
            <OverlayToggle label="Centroids" checked={settings.centroids} disabled={!enabled}
              onChange={checked => patch({ centroids: checked })} />
            <OverlayToggle label="Triangles" checked={settings.triangles} disabled={!enabled}
              onChange={checked => patch({ triangles: checked })} />
            <OverlayToggle label="Bonds" checked={settings.bonds} disabled={!enabled}
              onChange={checked => patch({ bonds: checked })} />
            <OverlayToggle label="Cluster colors" checked={settings.clusterColors} disabled={!enabled}
              onChange={checked => patch({ clusterColors: checked })} />
            <OverlayToggle label="Event state" checked={settings.topologyEvent} disabled={!enabled}
              onChange={checked => patch({ topologyEvent: checked })} />
            <OverlayToggle label="Collider delta" checked={settings.colliderDelta} disabled={!enabled}
              onChange={checked => patch({ colliderDelta: checked })} />
          </div>
          {settings.selectedBondId && (!applied || enabled) && <p role="status" className="break-all rounded border border-cyan-900/70 bg-cyan-950/20 p-2 font-mono text-[9px] text-cyan-200">
            Selected bond · {settings.selectedBondId}
          </p>}
          <p className="text-[10px] leading-4 text-gray-500">Event state names the active topology. Bond lines show intact, unbreakable or realized-broken state and can be selected on Canvas. Diagnostics never appear in preview, playback or export; triangle lines remain a diagnostic fan.</p>
        </>}
    </Fieldset>
  </div>
}

function OverlayToggle({ label, checked, disabled, onChange }: {
  readonly label: string
  readonly checked: boolean
  readonly disabled: boolean
  readonly onChange: (checked: boolean) => void
}) {
  return <label className={`${toggleRowClass} ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)}
      className="size-4 accent-blue-500" />
    <span>{label}</span>
  </label>
}
