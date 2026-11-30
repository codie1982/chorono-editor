'use client'

import { useState } from 'react'
import { PBR_MATERIAL_PRESETS, pbrPresetValues } from '@/lib/model3d/material/pbrPresets'
import type { PbrSurface } from '@/lib/model3d/material/pbrSurface'
import styles from '../ModelTaskWorkspace.module.css'

/** Choose a base surface preset and commit one patch through the owning
 * material inspector. The selection is local to this inspector instance. */
export function ModelMaterialPresets({ surface, onChange }: {
  surface: PbrSurface
  onChange(patch: Partial<PbrSurface>): void
}) {
  const [choice, setChoice] = useState('')
  const preset = PBR_MATERIAL_PRESETS.find(item => item.id === choice)
  const values = preset && pbrPresetValues(preset)
  const applied = values && Object.entries(values).every(([key, value]) => surface[key as keyof PbrSurface] === value)
  const overrides = surface.stack?.length || surface.graph?.links.some(link =>
    link.to.node === 'output' && link.from.node !== 'base' && link.to.port in (values ?? {}))
  return <div className={styles.presetPicker}>
    <label className={styles.field}>PBR preset
      <select value={choice} onChange={event => setChoice(event.target.value)}>
        <option value="">Choose preset</option>
        {PBR_MATERIAL_PRESETS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <button type="button" className={styles.listButton} disabled={!values || applied} onClick={() => values && onChange(values)}>Apply preset</button>
    {values && <p className={styles.muted} role="status">
      {applied ? `${preset.label} values applied.` : preset.label === 'Alpha Cutout' ? 'Uses the Base Color texture’s alpha.' : ''}
      {overrides ? ' Connected graph values and legacy layers can override base factors.' : ''}
    </p>}
  </div>
}
