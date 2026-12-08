import type { PathBounds } from '../../geometry/computePathBounds'
import { isGameComponentFieldValue } from '../componentRegistry'
import { GAME_DISPLAY_SAFE_AREA_MAX, gameDisplayTransform, visibleGameDesignBounds,
  type GameDisplayInsets, type GameDisplaySize } from '../render/gameDisplayTransform'
import type { GameDisplaySettings } from '../setup/gameSettings'

export const GAME_HUD_SAFE_AREA_MAX = GAME_DISPLAY_SAFE_AREA_MAX
export const GAME_HUD_LABEL_MAX = 48
export const GAME_HUD_SIZE_MAX = 8192
export const GAME_HUD_MARGIN_MAX = 8192

/** Game-owned screen Health widget. Insets are fractions of the whole design
 * size. Widget dimensions and edge margins are design pixels. An optional
 * composition uses the Game project's existing 2D composition identity. */
export interface GameHudSourceV1 {
  readonly version: 1
  readonly compositionId?: string
  readonly safeArea: GameDisplayInsets
  readonly health: {
    readonly label: string
    readonly anchorX: 'left' | 'center' | 'right'
    readonly anchorY: 'top' | 'center' | 'bottom'
    readonly width: number
    readonly height: number
    readonly marginX: number
    readonly marginY: number
  }
}

/** Built-in dimensions for a newly configured HUD. Older games can omit HUD
 * source and use their existing default presentation. */
export const DEFAULT_GAME_HUD: GameHudSourceV1 = Object.freeze({
  version: 1,
  safeArea: Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 }),
  health: Object.freeze({ label: 'Health', anchorX: 'left', anchorY: 'top', width: 360, height: 104, marginX: 12, marginY: 20 }),
})

/** A bounded real allows fractional design pixels and normalized insets. */
function within(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
}

/** Validate one persisted HUD at the source boundary. Composition presence is
 * checked by the owning Game asset resolver. Unknown top-level metadata stays
 * intact. The error names the field so the editor can associate the diagnostic. */
export function assertGameHud(value: unknown): asserts value is GameHudSourceV1 {
  const hud = value as GameHudSourceV1 | undefined
  if (!hud || typeof hud !== 'object' || Array.isArray(hud) || hud.version !== 1) throw new Error('Invalid HUD at hud.version.')
  if (hud.compositionId !== undefined && !isGameComponentFieldValue('visual2d.compositionId', hud.compositionId)) {
    throw new Error('Invalid HUD composition at hud.compositionId.')
  }
  const { safeArea, health } = hud
  if (!safeArea || ![safeArea.top, safeArea.right, safeArea.bottom, safeArea.left].every(value => within(value, GAME_HUD_SAFE_AREA_MAX))) {
    throw new Error(`HUD safe area must be between 0 and ${GAME_HUD_SAFE_AREA_MAX} at hud.safeArea.`)
  }
  if (!health || typeof health.label !== 'string' || !health.label.trim() || health.label.length > GAME_HUD_LABEL_MAX
    || /[\u0000-\u001f\u007f]/.test(health.label)) {
    throw new Error(`Use a single-line HUD label of 1 to ${GAME_HUD_LABEL_MAX} characters at hud.health.label.`)
  }
  if ((health.anchorX !== 'left' && health.anchorX !== 'center' && health.anchorX !== 'right')
    || (health.anchorY !== 'top' && health.anchorY !== 'center' && health.anchorY !== 'bottom')) {
    throw new Error('Invalid HUD Health anchor at hud.health.anchor.')
  }
  if (!within(health.width, GAME_HUD_SIZE_MAX) || health.width === 0 || !within(health.height, GAME_HUD_SIZE_MAX) || health.height === 0) {
    throw new Error(`HUD Health dimensions must be greater than 0 and at most ${GAME_HUD_SIZE_MAX} at hud.health.size.`)
  }
  if (!within(health.marginX, GAME_HUD_MARGIN_MAX) || !within(health.marginY, GAME_HUD_MARGIN_MAX)) {
    throw new Error(`HUD Health margins must be between 0 and ${GAME_HUD_MARGIN_MAX} at hud.health.margin.`)
  }
}

/** Compare saved settings without relying on object identity or key order.
 * Explicitly authored defaults and an omitted HUD remain distinct. */
export function sameGameHud(a?: GameHudSourceV1, b?: GameHudSourceV1): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.version === b.version && a.compositionId === b.compositionId
    && a.safeArea.top === b.safeArea.top && a.safeArea.right === b.safeArea.right
    && a.safeArea.bottom === b.safeArea.bottom && a.safeArea.left === b.safeArea.left
    && a.health.label === b.health.label && a.health.anchorX === b.health.anchorX && a.health.anchorY === b.health.anchorY
    && a.health.width === b.health.width && a.health.height === b.health.height
    && a.health.marginX === b.health.marginX && a.health.marginY === b.health.marginY
}

/** The layout adapter returns both safe area and widget in unscaled design
 * pixels. Screen clipping and device pixels remain platform-owned. */
export interface GameHudLayout {
  readonly safeArea: Readonly<PathBounds>
  readonly health: Readonly<PathBounds>
}

/** Place an edge-anchored widget with whatever margin still fits. Center
 * ignores edge margins and preserves equal free space on either side. */
function anchoredPosition(start: number, extent: number, size: number, margin: number,
  anchor: GameHudSourceV1['health']['anchorX' | 'anchorY']): number {
  const free = Math.max(0, extent - size)
  if (anchor === 'center') return start + free / 2
  const boundedMargin = Math.min(free, margin)
  if (anchor === 'left' || anchor === 'top') return start + boundedMargin
  return start + free - boundedMargin
}

/** Resolve a positive finite display size using the same centered placement as
 * the Game renderer. Fill crops the safe area to the visible device rectangle;
 * Fit and Integer letterboxing never extend it. Shrink the widget uniformly
 * only if it cannot fit within the intersected design bounds. This calculation
 * has no world/camera position or HUD gameplay state. */
export function resolveGameHudLayout(hud: GameHudSourceV1, design: GameDisplaySize, device: GameDisplaySize,
  scaling: GameDisplaySettings['scaling']): GameHudLayout {
  if (![design.width, design.height, device.width, device.height].every(size => Number.isFinite(size) && size > 0)) {
    throw new RangeError('Game HUD layout requires positive finite design and device sizes.')
  }
  const placement = gameDisplayTransform(design, device, scaling)
  const safeArea = visibleGameDesignBounds(design, device, placement, hud.safeArea)
  const health = hud.health
  const scale = Math.min(1, safeArea.width / health.width, safeArea.height / health.height)
  const width = Math.min(safeArea.width, health.width * scale)
  const height = Math.min(safeArea.height, health.height * scale)
  return { safeArea, health: {
    x: anchoredPosition(safeArea.x, safeArea.width, width, health.marginX, health.anchorX),
    y: anchoredPosition(safeArea.y, safeArea.height, height, health.marginY, health.anchorY),
    width, height,
  } }
}
