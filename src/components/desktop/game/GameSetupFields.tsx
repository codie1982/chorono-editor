'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import {
  DEFAULT_GAME_SETTINGS, GAME_DISPLAY_MAX, GAME_DISPLAY_PRESETS, GAME_DISPLAY_SCALING,
  type GameDisplaySettings,
} from '@/lib/game/setup/gameSettings'
import type { GameDefinition } from '@/lib/game/types'
import styles from './gameSetup.module.css'

const scaleLabels: Record<GameDisplaySettings['scaling'], string> = {
  fit: 'Fit', fill: 'Fill', stretch: 'Stretch', integer: 'Integer',
}

/** Shared, authorable screen fields. Applying a preset changes both design
 * dimensions and leaves the scaling policy selected by the user intact. */
export function GameDisplayFields({ display, onChange }: {
  display: GameDisplaySettings
  onChange(display: GameDisplaySettings): void
}) {
  const preset = GAME_DISPLAY_PRESETS.find(item => item.width === display.width && item.height === display.height)
  return <>
    <label className={styles.control}>
      <span>Resolution preset</span>
      <select value={preset?.id ?? ''} onChange={event => {
        const selected = GAME_DISPLAY_PRESETS.find(item => item.id === event.currentTarget.value)
        if (selected) onChange({ ...display, width: selected.width, height: selected.height })
      }}>
        <option value="" disabled>Custom size</option>
        {GAME_DISPLAY_PRESETS.map(item => <option key={item.id} value={item.id}>{item.label} ({item.width} × {item.height})</option>)}
      </select>
    </label>
    <div className={styles.pair}>
      <div className={styles.control}>
        <span>Width (px)</span>
        <ScrubInput value={display.width} onChange={width => onChange({ ...display, width })} clampInput={false}
          fieldLabel="Width (px)" min={1} max={GAME_DISPLAY_MAX} integer step={1} resetValue={DEFAULT_GAME_SETTINGS.display.width} />
      </div>
      <div className={styles.control}>
        <span>Height (px)</span>
        <ScrubInput value={display.height} onChange={height => onChange({ ...display, height })} clampInput={false}
          fieldLabel="Height (px)" min={1} max={GAME_DISPLAY_MAX} integer step={1} resetValue={DEFAULT_GAME_SETTINGS.display.height} />
      </div>
    </div>
    <label className={styles.control}>
      <span>Scaling mode</span>
      <select value={display.scaling} onChange={event => {
        const scaling = GAME_DISPLAY_SCALING.find(item => item === event.currentTarget.value)
        if (scaling) onChange({ ...display, scaling })
      }}>
        {GAME_DISPLAY_SCALING.map(item => <option key={item} value={item}>{scaleLabels[item]}</option>)}
      </select>
    </label>
  </>
}

/** Present the currently implemented packaging adapters as project defaults. */
export function GameTargetField({ value, onChange }: {
  value: GameDefinition['buildProfile']
  onChange(target: GameDefinition['buildProfile']): void
}) {
  return <label className={styles.control}>
    <span>Build target</span>
    <select value={value ?? ''} onChange={event => {
      const target = event.currentTarget.value
      onChange(target === 'web' || target === 'mac-arm64' ? target : undefined)
    }}>
      <option value="">Choose at export</option>
      <option value="web">Web</option>
      <option value="mac-arm64">macOS ARM64</option>
      <option disabled>Windows · adapter unavailable</option>
      <option disabled>Android · adapter unavailable</option>
      <option disabled>iOS · adapter unavailable</option>
    </select>
  </label>
}
