'use client'

import { useState } from 'react'
import { modelRenderIntegerLimits } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

const presets = {
  Image: [{ name: 'Square', width: 1080, height: 1080 }, { name: 'Portrait', width: 1080, height: 1350 }],
  Film: [{ name: 'Full HD', width: 1920, height: 1080 }, { name: 'HD', width: 1280, height: 720 }, { name: 'Scope', width: 2048, height: 858 }],
  Social: [{ name: 'Instagram Story', width: 1080, height: 1920 }, { name: 'Instagram Post', width: 1080, height: 1350 }],
} as const
const scales = [0.25, 0.5, 1, 2, 4]
type Size = { width: number; height: number }
type FramePreset = Size & { name: string }

/** Edit output pixels with the existing scene validators. Multipliers sample
 * the chosen base size each time and leave unsupported sizes unselectable. */
export function ModelRenderFrameSettings({ width, height, onSize }: Size & { onSize(size: Size): void }) {
  const [category, setCategory] = useState<keyof typeof presets>('Image')
  const [basis, setBasis] = useState<{ base: FramePreset; output: Size; scale: number }>()
  const selected = basis?.output.width === width && basis.output.height === height ? basis : undefined
  const base = selected?.base ?? { name: 'Custom', width, height }
  const scale = selected?.scale ?? 1
  const limits = modelRenderIntegerLimits.resolution
  /** Apply a preset base and publish both dimensions in one scene edit. */
  const apply = (preset: FramePreset, factor: number) => {
    const output = { width: Math.round(preset.width * factor), height: Math.round(preset.height * factor) }
    setBasis({ base: preset, scale: factor, output })
    onSize(output)
  }
  return <>
    <div className={styles.frameOptions} role="group" aria-label="Output format category">
      {(Object.keys(presets) as (keyof typeof presets)[]).map(item => <button type="button" key={item}
        className={styles.button} aria-pressed={item === category} onClick={() => setCategory(item)}>{item}</button>)}
    </div>
    <div className={styles.framePresets} role="group" aria-label="Resolution presets">
      {presets[category].map(preset => <button type="button" key={preset.name}
        className={styles.button} aria-pressed={base.name === preset.name} onClick={() => apply(preset, 1)}>
        <span className={styles.framePresetIcon} aria-hidden="true">
          <span style={{ width: Math.min(26, 26 * preset.width / preset.height), height: Math.min(26, 26 * preset.height / preset.width) }} />
        </span>
        <span>{preset.name}</span><small>{preset.width} × {preset.height}</small>
      </button>)}
    </div>
    <div className={styles.frameOptions} role="group" aria-label="Resolution scale">
      {scales.map(factor => {
        const valid = [base.width, base.height].every(value => Math.round(value * factor) >= limits.min && Math.round(value * factor) <= limits.max)
        return <button type="button" className={styles.button} key={factor} aria-pressed={factor === scale}
          title={valid ? `${Math.round(base.width * factor)} × ${Math.round(base.height * factor)} px` : `Supported size: ${limits.min}–${limits.max} px per side`}
          disabled={!valid} onClick={() => apply(base, factor)}>{factor}×</button>
      })}
    </div>
    <div className={styles.pair}>
      <ModelNumber layout="column" label="Width (px)" value={width} {...limits}
        onChange={width => { setBasis(undefined); onSize({ width, height }) }} />
      <ModelNumber layout="column" label="Height (px)" value={height} {...limits}
        onChange={height => { setBasis(undefined); onSize({ width, height }) }} />
    </div>
  </>
}
