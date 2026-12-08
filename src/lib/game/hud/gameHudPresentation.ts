import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { GameFrame } from '../runtime/GameSession'

export const gameHudColors = {
  panel: '#101e2aee', border: '#718999', text: '#ffded8', track: '#27384b', fill: '#fa9a90', scrim: '#08111d60',
} as const
export const gameHudFont = 'system-ui, sans-serif'
export const gameHudFontWeight = 700

/** Resolve the display value from the completed tick for a real player. The
 * behavior runtime can offer its health default even in a playerless level. */
export function gameHudHealth(frame?: Pick<GameFrame, 'actors' | 'health'>): number | undefined {
  return frame?.health !== undefined && frame.actors.some(actor => actor.isPlayer) ? frame.health : undefined
}

/** Sample visual-only artwork at the same presentation fraction as the
 * camera. A paused or stepped frame has alpha one and holds its artwork. */
export function gameHudTimeMs({ tick, alpha }: Pick<GameFrame, 'tick' | 'alpha'>): number {
  return Math.max(0, tick - 1 + alpha) * (1000 / GAME_STEP_HZ)
}

/** Keep HUD coordinates and readability consistent in CSS and Canvas. All
 * dimensions share the layout's design-pixel basis before device scaling. */
export function gameHudPanelMetrics(width: number, height: number) {
  const inset = Math.min(16, width / 8, height / 7)
  const innerWidth = Math.max(0, width - 2 * inset)
  return {
    inset, innerWidth,
    border: Math.min(1.5, inset / 2),
    radius: Math.min(7, inset / 2),
    fontSize: Math.min(29, innerWidth / 5, (height - 2 * inset) * 0.63),
    barHeight: Math.min(10, height / 6),
  }
}

/** Match the numeric label and the uncapped precision of the fill in both hosts. */
export function gameHudHealthDisplay(health: number) {
  return {
    value: String(Number(health.toFixed(2))),
    fraction: Math.min(1, Math.max(0, health / 100)),
  }
}
