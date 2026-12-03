'use client'

import { useEffect, useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import {
  GAME_DISPLAY_MAX, GAME_DISPLAY_PRESETS, GAME_DISPLAY_SCALING, gameDisplayIssue, type GameDisplaySettings,
} from '@/lib/game/setup/gameSettings'
import { NumberField } from './GameInspectorInputs'
import type { GameViewportProjection, GameViewportSize } from './gameViewportGeometry'
import styles from './gameViewportSettings.module.css'

type DisplayPreset = 'design' | 'custom' | typeof GAME_DISPLAY_PRESETS[number]['id']

interface GameViewportPreferences {
  projection: GameViewportProjection
  realtime: boolean
  showFps: boolean
  showGrid: boolean
  showColliders: boolean
  preset: DisplayPreset
  custom?: GameViewportSize
  scaling?: GameDisplaySettings['scaling']
}

const defaults: GameViewportPreferences = {
  projection: '2d', realtime: true, showFps: true, showGrid: true, showColliders: true, preset: 'design',
}
const preferenceKey = 'chorono.gameViewport.v1'

/** Resolve a supported local preview preset by its stored, stable identifier. */
function isPreset(value: unknown): value is DisplayPreset {
  return value === 'design' || value === 'custom' || GAME_DISPLAY_PRESETS.some(preset => preset.id === value)
}

/** Resolve the device frame dimensions. The project design resolution is the
 * fallback for legacy, cleared and resumable custom preferences. */
function previewSize(preferences: GameViewportPreferences, design: GameDisplaySettings): GameViewportSize {
  if (preferences.preset === 'custom') return preferences.custom ?? design
  return GAME_DISPLAY_PRESETS.find(preset => preset.id === preferences.preset) ?? design
}

/** Keep the browser profile's viewport choices outside project source and
 * Undo history. Corrupt or inaccessible storage leaves validated defaults. */
export function useGameViewportPreferences() {
  const [preferences, update] = useState(defaults)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(preferenceKey)
      if (!raw) return
      const saved: Partial<GameViewportPreferences> = JSON.parse(raw)
      const yesNo = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback
      const custom = saved.custom && !gameDisplayIssue({ ...saved.custom, scaling: 'fit' }) ? saved.custom : undefined
      update({
        projection: saved.projection === '2.5d' ? '2.5d' : '2d',
        realtime: yesNo(saved.realtime, defaults.realtime), showFps: yesNo(saved.showFps, defaults.showFps),
        showGrid: yesNo(saved.showGrid, defaults.showGrid), showColliders: yesNo(saved.showColliders, defaults.showColliders),
        preset: isPreset(saved.preset) ? saved.preset : defaults.preset,
        custom, scaling: saved.scaling && GAME_DISPLAY_SCALING.includes(saved.scaling) ? saved.scaling : undefined,
      })
    } catch { /* Viewport preferences can be unavailable in a restricted session. */ }
  }, [])
  /** Persist a complete preference snapshot after each explicit edit. */
  const setPreferences = (next: GameViewportPreferences) => {
    update(next)
    try { window.localStorage.setItem(preferenceKey, JSON.stringify(next)) }
    catch { /* The current viewport keeps the in-memory setting. */ }
  }
  return { preferences, setPreferences }
}

/** Use a native, keyboard-scoped dialog so controls remain usable when the
 * viewport dock is narrow or moved. Runtime transport keeps its own state. */
export function GameViewportSettings({ pane, preferences, display, onChange, onClose }: {
  pane: 'viewport' | 'preview'; preferences: GameViewportPreferences; display: GameDisplaySettings
  onChange(next: GameViewportPreferences): void; onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = pane === 'viewport' ? 'Viewport Settings' : 'Game Preview Settings'
  const device = previewSize(preferences, display)
  // TODO(Game Setup GS-3D-02): Bind 3D settings to the spatial renderer, camera, picking and capability checks.
  useNativeModal(dialog, 'select')

  /** Update a temporary device profile while keeping the project design size. */
  const changeDimension = (axis: keyof GameViewportSize, value: number) => {
    const size = Math.max(1, Math.min(GAME_DISPLAY_MAX, Math.round(value)))
    onChange({ ...preferences, custom: { ...device, [axis]: size } })
  }

  return <dialog ref={dialog} className={styles.dialog} aria-label={title}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <header><h2>{title}</h2></header>
    {pane === 'viewport' ? <>
      <label className={styles.field}><span>View</span>
        <select value={preferences.projection} onChange={event =>
          onChange({ ...preferences, projection: event.currentTarget.value === '2.5d' ? '2.5d' : '2d' })}>
          <option value="2d">2D</option>
          <option value="2.5d">2.5D</option>
          <option value="3d" disabled>3D · Requires a spatial renderer</option>
        </select>
      </label>
      <fieldset className={styles.toggles}>
        <legend>{preferences.projection === '2.5d' ? '2.5D display' : '2D display'}</legend>
        <label><input type="checkbox" checked={preferences.showGrid}
          onChange={event => onChange({ ...preferences, showGrid: event.currentTarget.checked })} /> Show grid</label>
        <label><input type="checkbox" checked={preferences.showColliders}
          onChange={event => onChange({ ...preferences, showColliders: event.currentTarget.checked })} /> Show colliders</label>
      </fieldset>
      <fieldset className={styles.toggles}>
        <legend>Presentation</legend>
        <label><input type="checkbox" checked={preferences.realtime}
          onChange={event => onChange({ ...preferences, realtime: event.currentTarget.checked })} /> Realtime editing</label>
        <label><input type="checkbox" checked={preferences.showFps}
          onChange={event => onChange({ ...preferences, showFps: event.currentTarget.checked })} /> Show measured FPS</label>
      </fieldset>
    </> : <>
      <label className={styles.field}><span>Preview resolution</span>
        <select value={preferences.preset} onChange={event => {
          const preset = event.currentTarget.value
          if (isPreset(preset)) onChange({ ...preferences, preset, custom: preset === 'custom' ? preferences.custom ?? device : preferences.custom })
        }}>
          <option value="design">Game design · {display.width} × {display.height}</option>
          {GAME_DISPLAY_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.label} · {preset.width} × {preset.height}</option>)}
          <option value="custom">Custom</option>
        </select>
      </label>
      {preferences.preset === 'custom' && <div className={styles.custom}>
        <NumberField label="Preview width" unit="px" value={device.width} min={1} max={GAME_DISPLAY_MAX}
          resetValue={display.width} disabled={false} onChange={value => changeDimension('width', value)} />
        <NumberField label="Preview height" unit="px" value={device.height} min={1} max={GAME_DISPLAY_MAX}
          resetValue={display.height} disabled={false} onChange={value => changeDimension('height', value)} />
      </div>}
      <label className={styles.field}><span>Scaling</span><select value={preferences.scaling ?? ''} onChange={event => {
        const mode = GAME_DISPLAY_SCALING.find(value => value === event.currentTarget.value)
        onChange({ ...preferences, scaling: mode })
      }}>
        <option value="">Game setting · {display.scaling}</option>
        {GAME_DISPLAY_SCALING.map(mode => <option key={mode} value={mode}>{mode.charAt(0).toUpperCase() + mode.slice(1)}</option>)}
      </select></label>
    </>}
    <footer><button type="button" className="desktop-project-button" onClick={onClose}>Done</button></footer>
  </dialog>
}

/** Resolve the temporary frame and scaling policy while preserving design pixels. */
export function gameViewportDisplay(preferences: GameViewportPreferences, design: GameDisplaySettings) {
  return { preview: previewSize(preferences, design), display: { ...design, scaling: preferences.scaling ?? design.scaling } }
}
