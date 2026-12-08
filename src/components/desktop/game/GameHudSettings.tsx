'use client'

import { useRef } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import {
  DEFAULT_GAME_HUD, GAME_HUD_LABEL_MAX, GAME_HUD_MARGIN_MAX, GAME_HUD_SAFE_AREA_MAX, GAME_HUD_SIZE_MAX,
  resolveGameHudLayout, type GameHudSourceV1,
} from '@/lib/game/hud/gameHud'
import { gameHudHealthDisplay } from '@/lib/game/hud/gameHudPresentation'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'
import { GameHudOverlay } from './GameHudOverlay'
import type { GameVisualRenderer } from './GameViewport'
import type { GameCompositionOption } from './gameAuthoring'
import styles from './gameHudSettings.module.css'
import setup from './gameSetup.module.css'

const insetFields = ['top', 'right', 'bottom', 'left'] as const
const dimensions = [
  { field: 'width', label: 'Health width', min: 0.1, max: GAME_HUD_SIZE_MAX },
  { field: 'height', label: 'Health height', min: 0.1, max: GAME_HUD_SIZE_MAX },
  { field: 'marginX', label: 'Health margin X', min: 0, max: GAME_HUD_MARGIN_MAX },
  { field: 'marginY', label: 'Health margin Y', min: 0, max: GAME_HUD_MARGIN_MAX },
] as const
const units = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const noCompositions: readonly GameCompositionOption[] = []

/** Present the same screen-space layout and widget as Play, scaled only for
 * this panel. Safe area and widget outlines stay visible at thumbnail size. */
function GameHudDesignPreview({ hud, display, health, composition, renderVisual }: {
  hud: GameHudSourceV1; display: GameDisplaySettings; health: number
  composition?: GameCompositionOption; renderVisual?: GameVisualRenderer
}) {
  const layout = resolveGameHudLayout(hud, display, display, display.scaling)
  const scale = Math.min(166 / display.width, 134 / display.height)
  const scaled = ({ x, y, width, height }: typeof layout.health) => ({ left: x * scale, top: y * scale, width: width * scale, height: height * scale })
  const artwork = composition && renderVisual?.(composition.id, 0)
  return <section className={`${setup.settingsCard} ${styles.preview}`} aria-label="HUD design preview">
    <h4>HUD design preview</h4>
    <div className={styles.previewArea}>
      <div className={styles.previewFrame} aria-hidden="true" style={{ width: display.width * scale, height: display.height * scale }}>
        <div className={styles.designStage} style={{ width: display.width, height: display.height, transform: `scale(${scale})` }}>
          <GameHudOverlay hud={hud} health={health} design={display} scaling={display.scaling} artwork={artwork} />
        </div>
        <div className={styles.safeGuide} style={scaled(layout.safeArea)} />
        <div className={styles.healthGuide} style={scaled(layout.health)} />
      </div>
    </div>
    <dl className={setup.summary}>
      <dt>Design screen</dt><dd>{display.width} × {display.height} px</dd>
      <dt>Preview health</dt><dd>{gameHudHealthDisplay(health).value} / 100</dd>
      <dt>Health position</dt><dd>{units.format(layout.health.x)}, {units.format(layout.health.y)} px</dd>
      <dt>Effective size</dt><dd>{units.format(layout.health.width)} × {units.format(layout.health.height)} px</dd>
    </dl>
  </section>
}

/** Edit HUD composition and placement entirely in the live Settings draft.
 * Enabling sets a game-wide health widget. Disabling clears the optional HUD
 * at Apply and can restore this modal's unsaved choices when re-enabled. */
export function GameHudSettings({ hud, display, previewHealth, compositions = noCompositions, disabled, active,
  navigationBlocked, renderVisual, onOpenSource, onChange, showEnable = true }: {
  hud?: GameHudSourceV1; display: GameDisplaySettings; previewHealth: number; compositions?: readonly GameCompositionOption[]
  disabled: boolean; active: boolean; navigationBlocked: boolean
  showEnable?: boolean
  renderVisual?: GameVisualRenderer; onOpenSource?(id: string): void; onChange(hud?: GameHudSourceV1): void
}) {
  const remembered = useRef<GameHudSourceV1>()
  const composition = compositions.find(option => option.id === hud?.compositionId)
  const missing = hud?.compositionId !== undefined && !composition

  /** Apply one health widget field to this Settings snapshot. */
  const editHealth = (change: Partial<GameHudSourceV1['health']>) => {
    if (hud) onChange({ ...hud, health: { ...hud.health, ...change } })
  }

  /** Attach the stable 2D source reference or detach the artwork only. */
  const selectComposition = (id: string) => {
    if (!hud || id === (hud.compositionId ?? '')) return
    if (id && compositions.some(option => option.id === id)) onChange({ ...hud, compositionId: id })
    else if (!id) {
      const { compositionId: _detached, ...unlinked } = hud
      onChange(unlinked)
    }
  }

  return <div className={styles.layout}>
    <div className={styles.grid}>
      <div className={styles.controls}>
        <section className={setup.settingsCard} aria-label="HUD source">
          <div className={styles.heading}>
            <h4>HUD</h4>
            {showEnable && <label className={styles.toggle}><input type="checkbox" checked={!!hud} disabled={disabled} onChange={event => {
              if (event.currentTarget.checked) onChange(remembered.current ?? DEFAULT_GAME_HUD)
              else { remembered.current = hud; onChange(undefined) }
            }} />Enable HUD</label>}
          </div>
          {!hud && <small>Show the controlled Player’s health over the game frame.</small>}
          {hud && <>
            <label className={setup.control}>
              <span>HUD composition</span>
              <select value={hud.compositionId ?? ''} disabled={disabled} aria-invalid={missing || undefined}
                onChange={event => selectComposition(event.currentTarget.value)}>
                <option value="">None · Built-in Health artwork</option>
                {missing && <option value={hud.compositionId} disabled>Missing composition · {hud.compositionId}</option>}
                {compositions.map(option => <option value={option.id} key={option.id}>{option.name}</option>)}
              </select>
            </label>
            {composition && onOpenSource && <button type="button" className="desktop-project-button" disabled={disabled || navigationBlocked}
              onClick={() => onOpenSource(composition.id)}>Open Source</button>}
            {missing && <small className={styles.issue} role="status">Choose an existing 2D composition or select None to detach the missing source.</small>}
            {composition && navigationBlocked && <small>Apply or revert pending settings before opening the source.</small>}
          </>}
        </section>
        {hud && <>
          <section className={setup.settingsCard} aria-label="Health widget">
            <h4>Health widget</h4>
            <label className={setup.control}><span>Health label</span>
              <input value={hud.health.label} disabled={disabled} maxLength={GAME_HUD_LABEL_MAX}
                aria-invalid={!hud.health.label.trim() || undefined} onChange={event => editHealth({ label: event.currentTarget.value })} />
            </label>
            <div className={styles.pair}>
              <label className={setup.control}><span>Horizontal anchor</span>
                <select value={hud.health.anchorX} disabled={disabled} onChange={event => {
                  const anchorX = event.currentTarget.value
                  if (anchorX === 'left' || anchorX === 'center' || anchorX === 'right') editHealth({ anchorX })
                }}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>
              </label>
              <label className={setup.control}><span>Vertical anchor</span>
                <select value={hud.health.anchorY} disabled={disabled} onChange={event => {
                  const anchorY = event.currentTarget.value
                  if (anchorY === 'top' || anchorY === 'center' || anchorY === 'bottom') editHealth({ anchorY })
                }}><option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option></select>
              </label>
              {dimensions.map(({ field, label, min, max }) => <div className={setup.control} key={field}>
                <span>{label} · px</span>
                <ScrubInput fieldLabel={label} value={hud.health[field]} min={min} max={max} resetValue={DEFAULT_GAME_HUD.health[field]}
                  step={1} clampInput={false} disabled={disabled} onChange={value => editHealth({ [field]: value })} />
              </div>)}
            </div>
            <small>Margins apply to the selected edges. A centered axis uses its safe area midpoint.</small>
          </section>
          <section className={setup.settingsCard} aria-label="HUD safe area">
            <h4>HUD safe area</h4>
            <div className={styles.pair}>
              {insetFields.map(edge => <div className={setup.control} key={edge}>
                <span className={styles.edge}>{edge} · %</span>
                <ScrubInput fieldLabel={`Safe area ${edge}`} value={Number((hud.safeArea[edge] * 100).toPrecision(12))}
                  min={0} max={GAME_HUD_SAFE_AREA_MAX * 100}
                  resetValue={DEFAULT_GAME_HUD.safeArea[edge] * 100} step={1} clampInput={false} disabled={disabled}
                  onChange={value => onChange({ ...hud, safeArea: { ...hud.safeArea, [edge]: value / 100 } })} />
              </div>)}
            </div>
            <small>Insets use the design width or height. Play also keeps the HUD inside the visible device frame.</small>
          </section>
        </>}
      </div>
      {active && hud && <GameHudDesignPreview hud={hud} display={display} health={previewHealth} composition={composition} renderVisual={renderVisual} />}
    </div>
  </div>
}
