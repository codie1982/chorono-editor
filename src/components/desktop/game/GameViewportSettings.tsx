'use client'

import { useEffect, useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import {
  GAME_INPUT_SOURCE_LABELS, GAME_PREVIEW_INPUT_SOURCES, type GamePreviewInputSource,
} from '@/lib/game/input/inputPresentation'
import { isGameLevelProfile } from '@/lib/game/levelProfile'
import {
  GAME_DISPLAY_MAX, GAME_DISPLAY_PRESETS, GAME_DISPLAY_SCALING, gameDisplayIssue, type GameDisplaySettings,
} from '@/lib/game/setup/gameSettings'
import { NumberField } from './GameInspectorInputs'
import type { GameViewportProjection, GameViewportSize } from './gameViewportGeometry'
import styles from './gameViewportSettings.module.css'

type DisplayPreset = 'design' | 'custom' | typeof GAME_DISPLAY_PRESETS[number]['id']

interface GameViewportPreferences {
  projection: 'profile' | GameViewportProjection
  realtime: boolean
  showFps: boolean
  showGrid: boolean
  showColliders: boolean
  showCameraFrame: boolean
  showActorGizmos: boolean
  showCameraGizmos: boolean
  showLightGizmos: boolean
  showEmitterGizmos: boolean
  preset: DisplayPreset
  inputSource: GamePreviewInputSource
  custom?: GameViewportSize
  scaling?: GameDisplaySettings['scaling']
}

const defaults: GameViewportPreferences = {
  projection: 'profile', realtime: true, showFps: true, showGrid: true, showColliders: true, showCameraFrame: true,
  showActorGizmos: true, showCameraGizmos: true, showLightGizmos: true, showEmitterGizmos: true,
  preset: 'design', inputSource: 'auto',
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
        projection: isGameLevelProfile(saved.projection) ? saved.projection : defaults.projection,
        realtime: yesNo(saved.realtime, defaults.realtime), showFps: yesNo(saved.showFps, defaults.showFps),
        showGrid: yesNo(saved.showGrid, defaults.showGrid), showColliders: yesNo(saved.showColliders, defaults.showColliders),
        showCameraFrame: yesNo(saved.showCameraFrame, defaults.showCameraFrame),
        showActorGizmos: yesNo(saved.showActorGizmos, defaults.showActorGizmos),
        showCameraGizmos: yesNo(saved.showCameraGizmos, defaults.showCameraGizmos),
        showLightGizmos: yesNo(saved.showLightGizmos, defaults.showLightGizmos),
        showEmitterGizmos: yesNo(saved.showEmitterGizmos, defaults.showEmitterGizmos),
        preset: isPreset(saved.preset) ? saved.preset : defaults.preset,
        inputSource: GAME_PREVIEW_INPUT_SOURCES.find(source => source === saved.inputSource) ?? defaults.inputSource,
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
export function GameViewportSettings({ pane, preferences, display, projection, spatial, onChange, onClose }: {
  pane: 'viewport' | 'preview'; preferences: GameViewportPreferences; display: GameDisplaySettings
  projection: GameViewportProjection
  spatial?: boolean
  onChange(next: GameViewportPreferences): void; onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = pane === 'viewport' ? 'Viewport Settings' : 'Game Preview Settings'
  const device = previewSize(preferences, display)
  // TODO(Game Setup GS-3D-02): Bind spatial Play camera and output preferences when the 3D runtime profile is available.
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
      {!spatial && <label className={styles.field}><span>View</span>
        <select value={preferences.projection} onChange={event => {
          const value = event.currentTarget.value
          onChange({ ...preferences, projection: isGameLevelProfile(value) ? value : 'profile' })
        }}>
          <option value="profile">Follow Level Profile</option>
          <option value="2d">2D</option>
          <option value="2.5d">2.5D</option>
          <option value="3d" disabled>3D · Open the 3D Scene view</option>
        </select>
      </label>}
      <fieldset className={styles.toggles}>
        <legend>{spatial ? '3D Scene display' : projection === '2.5d' ? '2.5D display' : '2D display'}</legend>
        <label><input type="checkbox" checked={preferences.showGrid}
          onChange={event => onChange({ ...preferences, showGrid: event.currentTarget.checked })} /> Show grid</label>
        <label><input type="checkbox" checked={preferences.showColliders}
          onChange={event => onChange({ ...preferences, showColliders: event.currentTarget.checked })} /> Show colliders</label>
        {!spatial && <><label><input type="checkbox" checked={preferences.showCameraFrame}
          onChange={event => onChange({ ...preferences, showCameraFrame: event.currentTarget.checked })} /> Show game camera frame</label>
        <label><input type="checkbox" checked={preferences.showActorGizmos}
          onChange={event => onChange({ ...preferences, showActorGizmos: event.currentTarget.checked })} /> Actor Gizmos</label>
        <label><input type="checkbox" checked={preferences.showCameraGizmos}
          onChange={event => onChange({ ...preferences, showCameraGizmos: event.currentTarget.checked })} /> Camera Gizmos</label>
        <label><input type="checkbox" checked={preferences.showLightGizmos}
          onChange={event => onChange({ ...preferences, showLightGizmos: event.currentTarget.checked })} /> Light Gizmos</label>
        <label><input type="checkbox" checked={preferences.showEmitterGizmos}
          onChange={event => onChange({ ...preferences, showEmitterGizmos: event.currentTarget.checked })} /> Emitter Gizmos</label></>}
      </fieldset>
      {!spatial && <fieldset className={styles.toggles}>
        <legend>Presentation</legend>
        <label><input type="checkbox" checked={preferences.realtime}
          onChange={event => onChange({ ...preferences, realtime: event.currentTarget.checked })} /> Realtime editing</label>
        <label><input type="checkbox" checked={preferences.showFps}
          onChange={event => onChange({ ...preferences, showFps: event.currentTarget.checked })} /> Show measured FPS</label>
      </fieldset>}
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
      <div className={styles.inputSection}>
        <label className={styles.field}><span>Preview input</span>
          <select value={preferences.inputSource} onChange={event => {
            const source = GAME_PREVIEW_INPUT_SOURCES.find(item => item === event.currentTarget.value)
            if (source) onChange({ ...preferences, inputSource: source })
          }}>
            {GAME_PREVIEW_INPUT_SOURCES.map(source => <option key={source} value={source}>{GAME_INPUT_SOURCE_LABELS[source]}</option>)}
          </select>
        </label>
        <p>Auto shows controls for the last device used. Choose a device to test its controls in this viewport.</p>
      </div>
    </>}
    <footer><button type="button" className="desktop-project-button" onClick={onClose}>Done</button></footer>
  </dialog>
}

/** Resolve the temporary frame and scaling policy while preserving design pixels. */
export function gameViewportDisplay(preferences: GameViewportPreferences, design: GameDisplaySettings) {
  return { preview: previewSize(preferences, design), display: { ...design, scaling: preferences.scaling ?? design.scaling } }
}
