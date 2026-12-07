'use client'

import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import type { ModelUvChannel } from '@/lib/model3d/uv/modelUvChannels'
import styles from './ModelTaskWorkspace.module.css'

/** Choose the viewed material slot and edit its own UV channel bindings. */
export function ModelMaterialSlots({ target, slots, active, native, uv, onSelect }: {
  target?: string; slots: readonly { id: string; name: string; color?: string }[]; active?: string; native?: boolean; onSelect(id: string): void
  uv?: { channels: readonly ModelUvChannel[]; fields: readonly { id: MaterialTexturePortId; label: string; value: string }[];
    disabled?: boolean; bind(field: MaterialTexturePortId, channel: string): void }
}) {
  const index = slots.findIndex(slot => slot.id === active)
  const slot = slots[index]
  const activeLabel = slot ? native && slot.id === 'base' ? 'Base slot' : `Slot ${index + 1}` : undefined
  return <section aria-label="Material slots" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No object selected'}</h2><p>{activeLabel ? `${activeLabel} · ${slot.name}` : 'Material slots'}</p></header>
    {slots.length ? <div className={styles.list}>{slots.map(slot => <button key={slot.id} type="button" className={styles.listButton}
      aria-pressed={active === slot.id} onClick={() => onSelect(slot.id)}>
      <span className={styles.swatch} aria-hidden="true" style={{ backgroundColor: slot.color }} />{slot.name}
    </button>)}</div> : <p className={styles.muted}>Select a model part with a material slot.</p>}
    {uv && <fieldset className={styles.section} disabled={uv.disabled}>
      <legend className="mb-2 font-medium">Mesh texture UVs</legend>
      {uv.fields.map(field => <label key={field.id} className={styles.field}>{field.label} UV
        <select value={field.value} onChange={event => uv.bind(field.id, event.target.value)}>
          <option value="">Material default</option>
          {uv.channels.map(channel => <option key={channel.id} value={channel.id}>
            {channel.name === `UV${channel.set}` ? channel.name : `UV${channel.set} · ${channel.name}`}
          </option>)}
        </select>
      </label>)}
    </fieldset>}
  </section>
}
