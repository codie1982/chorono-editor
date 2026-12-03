export const GAME_STEP_HZ = 60
const MAX_FRAME_DELTA_MS = 250
const MAX_STEPS_PER_FRAME = 5
const STEP_UNITS = 1_000_000

/** Preview accumulator at 60 Hz. Microseconds × 60 give an integer phase with
 * exact step boundaries. A conversion remainder keeps rounding independent of
 * how the host splits elapsed time into frames. Excess whole steps and clamped
 * time are reported as dropped milliseconds. The caller owns elapsed wall time.
 */
export class GameClock {
  private units = 0
  private microsecondRemainder = 0
  private dropped = 0

  get alpha(): number { return this.units / STEP_UNITS }
  get droppedMs(): number { return this.dropped }

  /** Account for one nonnegative finite wall interval, returning executable steps. */
  advance(deltaMs: number): number {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) throw new RangeError('Game frame duration must be finite and nonnegative.')
    const clampedMs = Math.min(deltaMs, MAX_FRAME_DELTA_MS)
    const microseconds = clampedMs * 1000 + this.microsecondRemainder
    const rounded = Math.round(microseconds)
    this.microsecondRemainder = microseconds - rounded
    this.units += rounded * GAME_STEP_HZ
    const due = Math.floor(this.units / STEP_UNITS)
    this.units %= STEP_UNITS
    const steps = Math.min(due, MAX_STEPS_PER_FRAME)
    this.dropped += deltaMs - clampedMs + (due - steps) * 1000 / GAME_STEP_HZ
    return steps
  }

  /** Drop the remaining admitted wall time after the active world has yielded
   * to its host at an exact tick. The next world starts with its own clock. */
  abandonRemaining(steps: number): void {
    this.dropped += (steps * STEP_UNITS + this.units) / (GAME_STEP_HZ * 1000)
    this.units = 0
    this.microsecondRemainder = 0
  }

  /** Reset preview timing for a stopped session. */
  reset(): void {
    this.units = 0
    this.microsecondRemainder = 0
    this.dropped = 0
  }
}
