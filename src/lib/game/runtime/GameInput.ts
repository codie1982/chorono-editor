const movementCodes = new Set(['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
const maxPendingInteractions = 256

export interface GameInputSample {
  readonly x: number
  readonly y: number
  readonly interactions: number
}

/** Detect one of the physical key codes supported by the portable input profile. */
export function isGameInputCode(code: string): boolean { return code === 'KeyE' || movementCodes.has(code) }

/** Session-owned keyboard and touch state. A host forwards input in delivery
 * order and clears it when focus is lost. Interaction edges survive their
 * release until the first consuming tick. Movement is the latest held state.
 */
export class GameInput {
  private readonly held = new Set<string>()
  private touchX = 0
  private touchY = 0
  private interactions = 0
  private overflowed = false

  /** Return whether a physical key belongs to gameplay. Key repeats add no edge. */
  press(code: string): boolean {
    if (!isGameInputCode(code)) return false
    if (code === 'KeyE' && !this.held.has(code)) this.pressInteract()
    this.held.add(code)
    return true
  }

  /** Release a physical key while retaining pending interaction edges. */
  release(code: string): boolean {
    return this.held.delete(code) || isGameInputCode(code)
  }

  /** Replace the touch stick's held vector in normalized input coordinates. */
  setTouchMove(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Game touch coordinates must be finite.')
    this.touchX = Math.max(-1, Math.min(1, x))
    this.touchY = Math.max(-1, Math.min(1, y))
  }

  /** Record one touch or keyboard interaction press. Overflow is surfaced at sampling. */
  pressInteract(): void {
    if (this.interactions === maxPendingInteractions) this.overflowed = true
    else this.interactions++
  }

  /** Drop all held input and buffered edges at a focus or lifecycle boundary. */
  clear(): void {
    this.held.clear()
    this.touchX = 0
    this.touchY = 0
    this.interactions = 0
    this.overflowed = false
  }

  /** Consume interaction edges once and length-limit movement, preserving weak analog input. */
  sample(): GameInputSample {
    if (this.overflowed) throw new Error('Game input overflow. Clear input before continuing.')
    const x = Number(this.held.has('KeyD') || this.held.has('ArrowRight'))
      - Number(this.held.has('KeyA') || this.held.has('ArrowLeft')) + this.touchX
    const y = Number(this.held.has('KeyS') || this.held.has('ArrowDown'))
      - Number(this.held.has('KeyW') || this.held.has('ArrowUp')) + this.touchY
    const magnitude = Math.max(1, Math.hypot(x, y))
    const interactions = this.interactions
    this.interactions = 0
    return { x: x / magnitude, y: y / magnitude, interactions }
  }
}
