'use client'

import type { ReactNode } from 'react'
import { resolveGameHudLayout, type GameHudSourceV1 } from '@/lib/game/hud/gameHud'
import { gameHudColors, gameHudFont, gameHudFontWeight, gameHudHealthDisplay, gameHudPanelMetrics } from '@/lib/game/hud/gameHudPresentation'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'
import styles from './gameHudOverlay.module.css'

/** Draw a read-only Health overlay inside a design-pixel surface. Its host
 * supplies the device transform and owns the optional composition playback.
 * HUD descendants remain outside gameplay pointer and keyboard capture. */
export function GameHudOverlay({ hud, design, device = design, scaling = 'fit', health, artwork }: {
  hud: GameHudSourceV1
  design: { width: number; height: number }
  device?: { width: number; height: number }
  scaling?: GameDisplaySettings['scaling']
  health: number
  artwork?: ReactNode
}) {
  const { health: box } = resolveGameHudLayout(hud, design, device, scaling)
  if (!box.width || !box.height) return null
  const { inset, border, radius, fontSize, barHeight } = gameHudPanelMetrics(box.width, box.height)
  const { value, fraction } = gameHudHealthDisplay(health)
  return <section className={styles.panel} aria-label="Game HUD" data-game-hud-health={health}
    data-game-hud-x={box.x} data-game-hud-y={box.y} data-game-hud-width={box.width} data-game-hud-height={box.height}
    style={{ left: box.x, top: box.y, width: box.width, height: box.height, borderRadius: radius,
      backgroundColor: gameHudColors.panel }}>
    {artwork && <>
      <div className={styles.artwork} aria-hidden="true">{artwork}</div>
      <div className={styles.artwork} style={{ backgroundColor: gameHudColors.scrim }} aria-hidden="true" />
    </>}
    <div className={styles.frame} aria-hidden="true" style={{ borderRadius: radius, border: `${border}px solid ${gameHudColors.border}` }} />
    <div className={styles.readout} aria-live="polite"
      style={{ left: inset, right: inset, top: inset, columnGap: inset / 2, fontSize,
        color: gameHudColors.text, fontFamily: gameHudFont, fontWeight: gameHudFontWeight }}>
      <span>{hud.health.label}</span> <strong>{value}</strong>
    </div>
    <div className={styles.track} aria-hidden="true"
      style={{ left: inset, right: inset, bottom: inset, height: barHeight, backgroundColor: gameHudColors.track }}>
      <div style={{ width: `${fraction * 100}%`, backgroundColor: gameHudColors.fill }} />
    </div>
  </section>
}
