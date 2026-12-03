import type { Level } from '../types'
import { GameBehaviorRuntime } from '../behavior/GameBehaviorRuntime'
import type { GameBehaviorConfiguration, GameBehaviorEvent, GameLevelRequest } from '../behavior'
import { GameClock, GAME_STEP_HZ } from './GameClock'
import { GameInput } from './GameInput'
import { sampleGameContacts, type GameEvent } from './contacts'
import { moveAgainstBoxes, strictlyInsideBox } from './kinematicCollision'
import { prepareGameLevel, type GameActorFrame } from './prepareLevel'

export interface GameFrame {
  readonly tick: number
  readonly width: number
  readonly height: number
  readonly actors: readonly GameActorFrame[]
  readonly previousActors: readonly GameActorFrame[]
  readonly alpha: number
  readonly events: readonly GameEvent[]
  readonly behaviorEvents: readonly GameBehaviorEvent[]
  readonly health?: number
  readonly levelRequest?: GameLevelRequest
  readonly targetId?: string
  readonly droppedMs: number
}

/** A fixed-step, host-driven Game 2D preview. The resolved Level is read once
 * during construction. Runtime input, positions, contacts and time belong to
 * the session and never alter source. Frames are detached readonly snapshots
 * with one actor order, suitable for interpolation and diagnostics. The host
 * handles its own RAF and stops forwarding wall time while paused or hidden.
 */
export class GameSession {
  readonly input = new GameInput()
  private readonly clock = new GameClock()
  private readonly prepared: ReturnType<typeof prepareGameLevel>
  private readonly solids: ReturnType<typeof prepareGameLevel>['borders']
  private behavior?: GameBehaviorRuntime
  private readonly initialFrame: GameFrame
  private state: 'paused' | 'playing' | 'stopped' = 'paused'
  private activeContacts: ReadonlySet<string> = new Set()
  private currentFrame: GameFrame

  constructor(level: Level, behavior?: GameBehaviorConfiguration) {
    if (behavior) this.behavior = new GameBehaviorRuntime(level, behavior)
    this.prepared = prepareGameLevel(level, this.consumedEntityIds)
    this.solids = [...this.prepared.borders, ...Array.from(this.prepared.solidActors.values())]
    const actors = this.behavior ? this.appearance(this.prepared.actors, this.behavior) : this.prepared.actors
    this.initialFrame = {
      tick: 0, width: level.width, height: level.height, actors, previousActors: actors,
      alpha: 1, droppedMs: 0, events: [], behaviorEvents: [], health: this.behavior?.health,
    }
    this.currentFrame = this.initialFrame
  }

  get frame(): GameFrame { return this.currentFrame }
  get isPaused(): boolean { return this.state === 'paused' }
  /** Copy the current level's consumed pickup IDs for isolated checkpoint use. */
  get consumedEntityIds(): readonly string[] { return this.behavior?.consumedEntityIds ?? [] }

  /** Resume a paused session. The next supplied interval starts at resume. */
  play(): void {
    if (this.state === 'paused') this.state = 'playing'
  }

  /** Freeze the committed tick, cancel held input and snap interpolation to it. */
  pause(): void {
    if (this.state !== 'playing') return
    this.state = 'paused'
    this.input.clear()
    this.currentFrame = { ...this.currentFrame, previousActors: this.currentFrame.actors, alpha: 1, events: [], behaviorEvents: [] }
  }

  /** Permanently stop this session and return to the initial visual state. */
  stop(): void {
    this.state = 'stopped'
    this.input.clear()
    this.clock.reset()
    this.behavior = undefined
    this.activeContacts = new Set()
    this.currentFrame = this.initialFrame
  }

  /** Advance local preview by finite nonnegative elapsed milliseconds. When
   * playing, return events from all ticks completed in this call in tick order.
   */
  advance(deltaMs: number): GameFrame {
    if (this.state !== 'playing') return this.currentFrame
    if (this.currentFrame.levelRequest) return { ...this.currentFrame, events: [], behaviorEvents: [] }
    const steps = this.clock.advance(deltaMs)
    const events: GameEvent[] = []
    const behaviorEvents: GameBehaviorEvent[] = []
    for (let i = 0; i < steps; i++) {
      this.tick(events, behaviorEvents)
      if (this.behavior?.levelRequest) {
        this.clock.abandonRemaining(steps - i - 1)
        break
      }
    }
    const alpha = this.currentFrame.levelRequest ? 1 : this.clock.alpha
    this.currentFrame = { ...this.currentFrame, alpha, droppedMs: this.clock.droppedMs, events, behaviorEvents }
    return this.currentFrame
  }

  /** Advance one simulation tick while paused, irrespective of wall time. */
  step(): GameFrame {
    if (this.state !== 'paused') return this.currentFrame
    if (this.currentFrame.levelRequest) return { ...this.currentFrame, events: [], behaviorEvents: [] }
    const events: GameEvent[] = []
    const behaviorEvents: GameBehaviorEvent[] = []
    this.tick(events, behaviorEvents)
    this.currentFrame = { ...this.currentFrame, alpha: 1, events, behaviorEvents }
    return this.currentFrame
  }

  /** Consume a level request without claiming that the host loaded the level. */
  takeLevelRequest(): GameLevelRequest | undefined {
    const request = this.behavior?.takeLevelRequest()
    if (request) this.currentFrame = { ...this.currentFrame, levelRequest: undefined }
    return request
  }

  /** Resolve one tick from the latest held input and pending interaction edges. */
  private tick(events: GameEvent[], behaviorEvents: GameBehaviorEvent[]): void {
    const input = this.input.sample()
    const previousActors = this.currentFrame.actors
    const tick = this.currentFrame.tick + 1
    const { player, sensors, movedIds } = this.prepared
    const behavior = this.behavior
    const tickEvents: GameEvent[] = []
    let targetId: string | undefined
    let actors = previousActors
    if (player) {
      const actor = previousActors[player.index]
      const delta = { x: input.x * player.speed / GAME_STEP_HZ, y: input.y * player.speed / GAME_STEP_HZ }
      const movement = moveAgainstBoxes(actor, delta, this.collisionBoxes())
      const activeSensors = behavior ? sensors.filter(sensor => !behavior.isConsumed(sensor.id)) : sensors
      const contacts = sampleGameContacts(actor.id, tick, this.activeContacts, movement.legs, movement.position, activeSensors)
      this.activeContacts = contacts.activeAfter
      targetId = contacts.targetId
      tickEvents.push(...contacts.events)
      if (targetId) {
        for (let edge = 0; edge < input.interactions; edge++) tickEvents.push({ type: 'interact', tick, actorId: actor.id, targetId })
      }
      const dx = movement.position.x - actor.x
      const dy = movement.position.y - actor.y
      if (dx || dy || actor.velocity?.x || actor.velocity?.y) {
        const velocity = { x: dx * GAME_STEP_HZ, y: dy * GAME_STEP_HZ }
        actors = previousActors.map(other => {
          if (other.id === actor.id) return { ...other, ...movement.position, velocity }
          return movedIds.has(other.id) ? { ...other, x: other.x + dx, y: other.y + dy } : other
        })
      }
    }
    if (behavior) {
      const playerPose = player && actors[player.index]
      behaviorEvents.push(...behavior.tick(tick, tickEvents, this.activeContacts, (id, enabled) => {
        const bounds = this.prepared.solidActors.get(id)
        if (!bounds) return 'The entity has no supported solid collider.'
        if (enabled && playerPose && strictlyInsideBox(bounds, playerPose)) return 'The player occupies the solid collider.'
        return undefined
      }))
      actors = this.appearance(actors, behavior)
      if (targetId && behavior.isConsumed(targetId)) targetId = undefined
    }
    events.push(...tickEvents)
    this.currentFrame = {
      ...this.currentFrame, tick, previousActors, actors, targetId,
      health: behavior?.health, levelRequest: behavior?.levelRequest,
    }
  }

  /** Reuse fixed geometry and apply runtime collider enablement at step boundaries. */
  private collisionBoxes(): typeof this.solids {
    const behavior = this.behavior
    if (!behavior) return this.solids
    const boxes = this.prepared.borders.slice()
    this.prepared.solidActors.forEach((box, id) => { if (behavior.isSolid(id)) boxes.push(box) })
    return boxes
  }

  /** Project committed behavior onto the render snapshot and keep actor order. */
  private appearance(actors: readonly GameActorFrame[], behavior: GameBehaviorRuntime): readonly GameActorFrame[] {
    return actors.map((actor, index) => {
      const hidden = behavior.isConsumed(actor.id)
      const collider = behavior.isSolid(actor.id) ? this.prepared.actors[index].collider : undefined
      const door = behavior.doorPose(actor.id)
      if (actor.hidden === hidden && collider === actor.collider && door?.doorProgress === actor.doorProgress) return actor
      return { ...actor, hidden, collider, ...door }
    })
  }
}
