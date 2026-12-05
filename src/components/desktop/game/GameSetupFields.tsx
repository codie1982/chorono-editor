'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import { GAME_LEVEL_PROFILES, isGameLevelProfile } from '@/lib/game/levelProfile'
import { DEFAULT_GAME_SIDE_SCROLLER_PHYSICS, GAME_SIDE_SCROLLER_MAX_RATE } from '@/lib/game/physics2d'
import {
  DEFAULT_GAME_SETTINGS, GAME_DISPLAY_MAX, GAME_DISPLAY_PRESETS, GAME_DISPLAY_SCALING,
  type GameDisplaySettings,
} from '@/lib/game/setup/gameSettings'
import type { GameDefinition, GameLevelProfile, GameSideScrollerPhysics2D } from '@/lib/game/types'
import { NumberField } from './GameInspectorInputs'
import styles from './gameSetup.module.css'

const scaleLabels: Record<GameDisplaySettings['scaling'], string> = {
  fit: 'Fit', fill: 'Fill', stretch: 'Stretch', integer: 'Integer',
}

/** Author either a level's fixed-step simulation or the default for new
 * levels. Top Down is the legacy omitted value. Use one committed numeric
 * edit per scrub, regardless of whether the owner is a modal or the Inspector. */
export function GamePhysicsFields({ physics2d, defaultScope = false, disabled = false, onChange }: {
  physics2d?: GameSideScrollerPhysics2D
  defaultScope?: boolean
  disabled?: boolean
  onChange(value?: GameSideScrollerPhysics2D): boolean | void
}) {
  return <>
    <label className={styles.control}><span>{defaultScope ? 'Default physics preset' : 'Level physics preset'}</span>
      <select value={physics2d?.kind ?? 'top-down'} disabled={disabled} onChange={event =>
        onChange(event.currentTarget.value === 'side-scroller' ? DEFAULT_GAME_SIDE_SCROLLER_PHYSICS : undefined)}>
        <option value="top-down">Top Down</option>
        <option value="side-scroller">Side Scroller</option>
      </select>
    </label>
    {physics2d && <>
      <NumberField label={defaultScope ? 'Default gravity Y' : 'Gravity Y'} unit="du/s²" disabled={disabled}
        value={physics2d.gravityY} sourceRevision={physics2d} min={1} max={GAME_SIDE_SCROLLER_MAX_RATE}
        resetValue={DEFAULT_GAME_SIDE_SCROLLER_PHYSICS.gravityY} onChange={gravityY => onChange({ ...physics2d, gravityY })} />
      <NumberField label={defaultScope ? 'Default maximum fall speed' : 'Maximum fall speed'} unit="du/s" disabled={disabled}
        value={physics2d.maxFallSpeed} sourceRevision={physics2d} min={1} max={GAME_SIDE_SCROLLER_MAX_RATE}
        resetValue={DEFAULT_GAME_SIDE_SCROLLER_PHYSICS.maxFallSpeed} onChange={maxFallSpeed => onChange({ ...physics2d, maxFallSpeed })} />
    </>}
  </>
}

/** Display the built-in inputs of the active simulation. Each device maps
 * to the same actions in the edit and standalone Play hosts. */
export function GameMovementBindings({ sideScroller }: { sideScroller: boolean }) {
  return <dl className={styles.summary}>
    <dt>Keyboard</dt><dd>{sideScroller ? 'A / D or Left / Right · Space to jump · E to interact' : 'WASD or arrows · E to interact'}</dd>
    <dt>Touch</dt><dd>{sideScroller ? 'Left / Right · Jump · Interact' : 'Direction controls · Interact'}</dd>
    {sideScroller && <><dt>Gamepad</dt><dd>Left stick or D-pad · South button to jump</dd></>}
  </dl>
}

/** Select the authored profile inherited by newly created levels. */
export function GameLevelProfileField({ value, onChange }: {
  value?: GameLevelProfile
  onChange(profile: GameLevelProfile): void
}) {
  return <label className={styles.control}><span>Default level profile</span>
    <select value={value ?? '2d'} onChange={event => {
      const selected = event.currentTarget.value
      if (isGameLevelProfile(selected)) onChange(selected)
    }}>
      {GAME_LEVEL_PROFILES.map(profile => <option key={profile.id} value={profile.id} disabled={!profile.available}>
        {profile.available ? profile.label : `${profile.label} · ${profile.reason}`}
      </option>)}
    </select>
  </label>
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
