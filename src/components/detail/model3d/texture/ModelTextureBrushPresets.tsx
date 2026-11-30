'use client'

import { useState } from 'react'
import { MAX_TEXTURE_BRUSH_PRESETS, type TextureBrushPreset } from '@/lib/model3d/texture/textureBrushPresets'
import type { TextureBrush } from '@/lib/model3d/texture/textureLayerSource'
import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import styles from '../ModelTaskWorkspace.module.css'

/** Save authored settings in the Texture Set. Loading changes the tools
 * only, preserving existing strokes and undo history. */
export function ModelTextureBrushPresets({ presets, port, mask, brush, viewport, disabled, onEdit, onLoad }: {
  presets: readonly TextureBrushPreset[]
  port: MaterialTexturePortId
  mask: boolean
  brush: TextureBrush
  viewport: TextureBrushPreset['viewport']
  disabled: boolean
  onEdit(presets: readonly TextureBrushPreset[], label: string): void
  onLoad(preset: TextureBrushPreset): void
}) {
  const [name, setName] = useState('')
  const [selection, setSelection] = useState('')
  const target = mask ? 'mask' : 'layer'
  const choices = presets.filter(preset => preset.port === port && preset.target === target)
  const active = choices.find(preset => preset.id === selection)
  return <details className={styles.textureMask} aria-label="Brush presets">
    <summary>Brush presets</summary>
    <label className={styles.field}>Saved brush
      <select value={active?.id ?? ''} onChange={event => setSelection(event.target.value)}>
        <option value="">Choose a preset</option>
        {choices.map(preset => <option value={preset.id} key={preset.id}>{preset.name}</option>)}
      </select>
    </label>
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} disabled={disabled || !active}
        onClick={() => { if (active) onLoad(active) }}>Load brush preset</button>
      <button type="button" className={styles.listButton} disabled={disabled || !active}
        onClick={() => {
          if (active) onEdit(presets.filter(preset => preset.id !== active.id), 'Remove Texture Brush Preset')
          setSelection('')
        }}>Remove brush preset</button>
    </div>
    <label className={styles.field}>Brush preset name
      <input value={name} maxLength={80} disabled={disabled} onChange={event => setName(event.target.value)} />
    </label>
    <button type="button" className={styles.listButton} disabled={disabled || !name.trim() || presets.length >= MAX_TEXTURE_BRUSH_PRESETS}
      onClick={() => {
        const id = `tb_${crypto.randomUUID().replaceAll('-', '')}`
        onEdit([...presets, { id, name: name.trim(), port, target, brush, viewport }], 'Save Texture Brush Preset')
        setSelection(id)
        setName('')
      }}>Save brush preset</button>
  </details>
}
