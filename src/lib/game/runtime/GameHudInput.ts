import type { GameBehaviorEvent } from '../behavior/types'
import type { GameDataSnapshot, GameDataValue } from '../data/gameData'
import { isMotionGamePortAddress } from '../../animation/gameInterface'
import type { GameHudSignal } from '../ui-screen/motionHudBindings'
import { GAME_HUD_COMMAND_LIMIT } from './gameActionTick'

/** World-owned command queue and bounded stream of committed HUD signals.
 * A host focus-clear invalidates pending activation. Retaining a short signal
 * history lets a presentation consume catch-up ticks and batched updates. */
export class GameHudInput {
  private generation = -1
  private commands: string[] = []
  private signals?: readonly GameHudSignal[]

  get snapshot(): readonly GameHudSignal[] | undefined { return this.signals }

  /** Queue an activation from the current world and input generation. */
  enqueue(portId: string, generation: number): boolean {
    if (!isMotionGamePortAddress(portId)) return false
    if (this.generation !== generation) {
      this.commands = []
      this.generation = generation
    }
    if (this.commands.length >= GAME_HUD_COMMAND_LIMIT) return false
    this.commands.push(portId)
    return true
  }

  /** Consume at the next admitted tick. Replay owns the complete input for that tick. */
  take(generation: number, replay?: readonly string[]): readonly string[] {
    const next = replay ?? (generation === this.generation ? this.commands : [])
    this.commands = []
    return next
  }

  /** Retain actual value changes and committed pulses, in behavior order. */
  publish(events: readonly GameBehaviorEvent[], start: number, previous?: GameDataSnapshot): void {
    let next: GameHudSignal[] | undefined
    const data = new Map<string, GameDataValue>()
    for (let index = start; index < events.length; index++) {
      const event = events[index]
      if (event.kind === 'gameData') {
        const before = data.get(event.fieldId) ?? (previous && Object.hasOwn(previous, event.fieldId) ? previous[event.fieldId] : undefined)
        data.set(event.fieldId, event.value)
        if (before === event.value) continue
      } else if (event.kind !== 'hudSignal') continue
      next ??= []
      next.push(event)
    }
    if (next) this.signals = Object.freeze([...(this.signals ?? []), ...next].slice(-4096))
  }

  /** Release pending and published input when the world ends. */
  clear(): void {
    this.commands = []
    this.signals = undefined
  }
}
