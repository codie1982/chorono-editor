import type { GameSideScrollerPhysics2D } from './types'

export const GAME_SIDE_SCROLLER_MAX_RATE = 32768
export const GAME_SIDE_SCROLLER_MAX_WINDOW_TICKS = 120

/** Default downward acceleration and fall limit in Level design units/s² and units/s. */
export const DEFAULT_GAME_SIDE_SCROLLER_PHYSICS = {
  kind: 'side-scroller', gravityY: 980, maxFallSpeed: 920,
} as const satisfies GameSideScrollerPhysics2D

/** Legacy-compatible defaults for Player Motion. Grace and buffer use 60 Hz ticks. */
export const GAME_SIDE_SCROLLER_PLAYER_DEFAULTS = {
  jumpSpeed: 420, coyoteTicks: 6, jumpBufferTicks: 6,
} as const

export interface GameSideScrollerPlayerSettings {
  readonly jumpSpeed: number
  readonly coyoteTicks: number
  readonly jumpBufferTicks: number
}

/** Assert the admitted side-scroller level profile before preparing collision geometry. */
export function assertGameSideScrollerPhysics(value: unknown): asserts value is GameSideScrollerPhysics2D {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Side Scroller physics profile.')
  const physics = value as Partial<GameSideScrollerPhysics2D>
  if (physics.kind !== 'side-scroller') throw new Error('Invalid Side Scroller physics profile.')
  assertRate(physics.gravityY, 'Gravity')
  assertRate(physics.maxFallSpeed, 'Maximum fall speed')
}

/** Resolve optional Player Motion values. Invalid authored values fail before a world starts. */
export function gameSideScrollerPlayerSettings(source: Partial<GameSideScrollerPlayerSettings>): GameSideScrollerPlayerSettings {
  const { jumpSpeed = GAME_SIDE_SCROLLER_PLAYER_DEFAULTS.jumpSpeed, coyoteTicks = GAME_SIDE_SCROLLER_PLAYER_DEFAULTS.coyoteTicks,
    jumpBufferTicks = GAME_SIDE_SCROLLER_PLAYER_DEFAULTS.jumpBufferTicks } = source
  assertRate(jumpSpeed, 'Jump speed')
  assertTickWindow(coyoteTicks, 'Coyote time')
  assertTickWindow(jumpBufferTicks, 'Jump buffer')
  return { jumpSpeed, coyoteTicks, jumpBufferTicks }
}

/** Keep authored rates positive and within the existing planar Player speed bound. */
function assertRate(value: unknown, field: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > GAME_SIDE_SCROLLER_MAX_RATE) {
    throw new RangeError(`${field} must be between 1 and ${GAME_SIDE_SCROLLER_MAX_RATE}.`)
  }
}

/** A zero grace window disables buffering after the current tick. */
function assertTickWindow(value: unknown, field: string): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > GAME_SIDE_SCROLLER_MAX_WINDOW_TICKS) {
    throw new RangeError(`${field} must be a whole number from 0 to ${GAME_SIDE_SCROLLER_MAX_WINDOW_TICKS} ticks.`)
  }
}
