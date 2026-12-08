import { resolveGameLevelProfile } from '../levelProfile'
import type { GameAnimationEvent } from '../animation/contracts'
import type { GameAssemblyMotion } from '../assembly/gameAssemblyMotion'
import type { GameInputMap } from '../input/gameInputMap'
import { describeGameCameraFollowIssue } from '../render/gameCamera2DSource'
import { GameCamera2DTracker } from '../render/gameCamera2DTracking'
import type { GameCamera2D, GameLevelProfile, Level } from '../types'
import { GameBehaviorRuntime } from '../behavior/GameBehaviorRuntime'
import type { GameBehaviorBindingLevel } from '../behavior/compiler'
import type { BoundGameBehavior } from '../behavior/compiler'
import type { GameBehaviorDebugger, GameBehaviorDebugVisit } from '../behavior/debugger'
import type { GameBehaviorExecutable } from '../behavior/engine'
import type { GameBehaviorConfiguration, GameBehaviorEvent, GameBehaviorFlowRequest, GameBehaviorGraph, GameLevelRequest } from '../behavior'
import type { GameDataSnapshot } from '../data/gameData'
import { GameClock, GAME_STEP_HZ } from './GameClock'
import { GameInput } from './GameInput'
import { GameHudInput } from './GameHudInput'
import type { GameHudSignal } from '../ui-screen/motionHudBindings'
import { assertGameActionTick, type GameActionTick } from './gameActionTick'
import { GameSideScrollerMotion } from './GameSideScrollerMotion'
import type { GameBehaviorSpatial } from './GameBehaviorSpatial'
import type { GameWorldAnimations } from './GameWorldAnimations'
import { sampleGameContacts, type GameEvent } from './contacts'
import { moveAgainstBoxes, strictlyInsideBox, touchesHorizontalBoxFace } from './kinematicCollision'
import { prepareGameLevel, type GameActorFrame } from './prepareLevel'

/** Preview devices and host windows scale this pinned authored frame. */
export type GameCameraDesign = Readonly<Pick<Level, 'width' | 'height'>>

/** Snapshot of committed world poses and the Level's resolved render profile. */
export interface GameFrame {
  readonly tick: number
  readonly width: number
  readonly height: number
  readonly profile: GameLevelProfile
  readonly camera2d?: GameCamera2D
  readonly previousCamera2d?: GameCamera2D
  readonly cameraDesign?: GameCameraDesign
  readonly actors: readonly GameActorFrame[]
  readonly previousActors: readonly GameActorFrame[]
  readonly alpha: number
  readonly events: readonly GameEvent[]
  readonly behaviorEvents: readonly GameBehaviorEvent[]
  readonly animationEvents?: readonly GameAnimationEvent[]
  readonly health?: number
  readonly data?: GameDataSnapshot
  readonly hudSignals?: readonly GameHudSignal[]
  /** Presentation-only world identity. A transition resets the local HUD player. */
  readonly hudWorld?: object
  readonly flowRequest?: GameBehaviorFlowRequest
  readonly levelRequest?: GameLevelRequest
  readonly breakpoint?: GameBehaviorDebugVisit
  readonly targetId?: string
  readonly droppedMs: number
}

interface GameAdmittedSources {
  readonly spatial?: GameBehaviorSpatial
  readonly parameters?: GameBehaviorBindingLevel['parameters']
  readonly animations?: GameWorldAnimations
  readonly bindings?: ReadonlyMap<string, BoundGameBehavior>
  readonly inputMap?: GameInputMap
  readonly cameraDesign?: GameCameraDesign
}

/** A fixed-step, host-driven planar Game session. The resolved Level is read once
 * during construction. Runtime input, positions, contacts and time belong to
 * the session and never alter source. Frames are detached readonly snapshots
 * with one actor order, suitable for interpolation and diagnostics. The host
 * handles its own RAF and stops forwarding wall time while paused or hidden.
 */
export class GameSession {
  readonly input: GameInput
  private readonly clock = new GameClock()
  private readonly hudInput = new GameHudInput()
  private readonly prepared: ReturnType<typeof prepareGameLevel>
  private readonly solids: ReturnType<typeof prepareGameLevel>['fixedSolids']
  private readonly sideScroller?: GameSideScrollerMotion
  private readonly assemblyMotion?: GameAssemblyMotion
  private readonly cameraTracker?: GameCamera2DTracker
  private behavior?: GameBehaviorRuntime
  private behaviorDebugger?: GameBehaviorDebugger
  private recordInput?: (input: GameActionTick) => void
  private readonly initialFrame: GameFrame
  private state: 'paused' | 'playing' | 'stopped' = 'paused'
  private ticking = false
  private activeContacts: ReadonlySet<string> = new Set()
  private currentFrame: GameFrame

  constructor(level: Level, behavior?: GameBehaviorConfiguration, executable?: GameBehaviorExecutable,
    private readonly sources: GameAdmittedSources = {}) {
    const cameraIssue = describeGameCameraFollowIssue(level)
    if (cameraIssue) throw new Error(cameraIssue)
    const profile = resolveGameLevelProfile(level)
    this.assemblyMotion = sources.spatial?.motion
    if (behavior) this.behavior = new GameBehaviorRuntime(level, behavior, executable, sources.bindings, sources.parameters)
    this.prepared = prepareGameLevel(level, this.consumedEntityIds)
    this.solids = [...this.prepared.fixedSolids, ...Array.from(this.prepared.solidActors.values())]
    const player = this.prepared.player
    let initialActors: readonly GameActorFrame[] = this.prepared.actors
    if (level.physics2d && player?.sideScroller) {
      this.sideScroller = new GameSideScrollerMotion(level.physics2d, { ...player.sideScroller, speed: player.speed })
      const solids = this.collisionBoxes()
      initialActors = initialActors.map((actor, index) => index === player.index
        ? { ...actor, grounded: touchesHorizontalBoxFace(actor, solids, -1) } : actor)
    }
    this.input = new GameInput(!!level.physics2d, sources.inputMap)
    const poses = sources.animations?.sample(0, initialActors, []) ?? initialActors
    const actors = this.behavior ? this.appearance(poses, this.behavior) : poses
    const camera = level.camera2d
    let cameraDesign: GameCameraDesign | undefined
    if (camera?.follow) {
      const size = sources.cameraDesign ?? level
      cameraDesign = Object.freeze({ width: size.width, height: size.height })
      this.cameraTracker = new GameCamera2DTracker(level, cameraDesign, { ...camera, follow: camera.follow })
    }
    const camera2d = this.cameraTracker && player ? this.cameraTracker.initial(initialActors[player.index])
      : camera && Object.freeze({ id: camera.id, name: camera.name, x: camera.x, y: camera.y, viewHeight: camera.viewHeight })
    this.initialFrame = {
      tick: 0, width: level.width, height: level.height, profile, actors, previousActors: actors,
      camera2d, ...(this.cameraTracker && { previousCamera2d: camera2d, cameraDesign }),
      alpha: 1, droppedMs: 0, events: [], behaviorEvents: [], health: this.behavior?.health, data: this.behavior?.data,
      hudWorld: Object.freeze({}),
    }
    this.currentFrame = this.initialFrame
  }

  get frame(): GameFrame { return this.currentFrame }
  get isPaused(): boolean { return this.state === 'paused' }
  /** Schedule an authored HUD activation for the controlled Player's next tick. */
  enqueueHudCommand(portId: string): boolean {
    return this.state === 'playing' && this.acceptsHudCommands
      && this.hudInput.enqueue(portId, this.input.clearGeneration)
  }
  /** Whether the admitted Player graph can receive Motion command outputs. */
  get acceptsHudCommands(): boolean {
    const player = this.prepared.player
    return !!player && !!this.behavior?.acceptsHudCommand(this.currentFrame.actors[player.index].id)
  }
  /** Copy the current level's consumed pickup IDs for isolated checkpoint use. */
  get consumedEntityIds(): readonly string[] { return this.behavior?.consumedEntityIds ?? [] }

  /** Attach a world-local observer. Standalone sessions leave this detached. */
  setBehaviorDebugger(observer?: GameBehaviorDebugger): void {
    if (this.state === 'stopped') return
    this.behaviorDebugger = observer
  }

  /** Observe the detached input for each completed tick in this world,
   * including catch-up ticks. Stop discards the observer with the world. */
  setInputRecorder(observer?: (input: GameActionTick) => void): void {
    if (this.state !== 'stopped') this.recordInput = observer
  }

  /** Identify the currently executing graph revision for the debugger display. */
  behaviorGraphRevision(graphId: string): string | undefined {
    return this.behavior?.graphRevision(graphId)
  }

  /** Reload a compatible, already bound graph after the last complete tick.
   * An invalid or unbound candidate leaves the active world revision untouched. */
  reloadBehaviorGraph(graph: GameBehaviorGraph): { tick: number; graphId: string; revision: string } {
    if (this.state !== 'paused' || this.ticking || !this.behavior) throw new Error('Pause the running level before reloading its behavior graph at a tick boundary.')
    const revision = this.behavior.reloadGraph(graph, id => this.prepared.solidActors.has(id),
      (id, program) => this.sources.spatial?.assertBinding(id, program))
    return { tick: this.currentFrame.tick, graphId: graph.id, revision }
  }

  /** Resume a paused session. The next supplied interval starts at resume. */
  play(): void {
    if (this.state !== 'paused') return
    this.clearBreakpoint()
    this.state = 'playing'
  }

  /** Freeze the committed tick, cancel held input and snap interpolation to it. */
  pause(): void {
    if (this.state !== 'playing') return
    this.state = 'paused'
    this.input.clear('pause')
    this.currentFrame = { ...this.currentFrame, previousActors: this.currentFrame.actors, alpha: 1, events: [], behaviorEvents: [],
      ...(this.cameraTracker && { previousCamera2d: this.currentFrame.camera2d }),
      ...(this.sources.animations && { animationEvents: [] }) }
  }

  /** Permanently stop this session and return to the initial visual state. */
  stop(): void {
    if (this.state === 'stopped') return
    this.state = 'stopped'
    this.input.clear('stop')
    this.hudInput.clear()
    this.recordInput = undefined
    this.clock.reset()
    this.behavior = undefined
    this.behaviorDebugger?.reset()
    this.behaviorDebugger = undefined
    this.sources.spatial?.dispose()
    this.sources.animations?.dispose()
    this.activeContacts = new Set()
    this.currentFrame = this.initialFrame
  }

  /** Advance local preview by finite nonnegative elapsed milliseconds. When
   * playing, return events from all ticks completed in this call in tick order.
   * A replay provider may supply a normalized sample for each executing local
   * tick, including catch-up work. Paused or deferred ticks never consume it.
   */
  advance(deltaMs: number, recordedInput?: (tick: number) => GameActionTick): GameFrame {
    if (this.state !== 'playing') return this.currentFrame
    if (this.currentFrame.flowRequest || this.currentFrame.levelRequest) return this.withoutEvents()
    const steps = this.clock.advance(deltaMs)
    const events: GameEvent[] = []
    const behaviorEvents: GameBehaviorEvent[] = []
    const animationEvents: GameAnimationEvent[] = []
    let breakpoint: GameBehaviorDebugVisit | undefined
    for (let i = 0; i < steps; i++) {
      breakpoint = this.tick(events, behaviorEvents, animationEvents, recordedInput?.(this.currentFrame.tick + 1))
      if (breakpoint || this.currentFrame.flowRequest || this.currentFrame.levelRequest) {
        this.clock.abandonRemaining(steps - i - 1)
        break
      }
    }
    if (breakpoint) {
      this.state = 'paused'
      this.input.clear('breakpoint')
      this.currentFrame = { ...this.currentFrame, previousActors: this.currentFrame.actors, breakpoint,
        ...(this.cameraTracker && { previousCamera2d: this.currentFrame.camera2d }) }
    }
    const alpha = breakpoint || this.currentFrame.flowRequest || this.currentFrame.levelRequest ? 1 : this.clock.alpha
    this.currentFrame = { ...this.currentFrame, alpha, droppedMs: this.clock.droppedMs, events, behaviorEvents,
      ...(this.sources.animations && { animationEvents }) }
    return this.currentFrame
  }

  /** Advance one simulation tick while paused, irrespective of wall time.
   * A validated replay sample uses the same physics and behavior phases. */
  step(recordedInput?: GameActionTick): GameFrame {
    if (this.state !== 'paused') return this.currentFrame
    this.clearBreakpoint()
    if (this.currentFrame.flowRequest || this.currentFrame.levelRequest) return this.withoutEvents()
    const events: GameEvent[] = []
    const behaviorEvents: GameBehaviorEvent[] = []
    const animationEvents: GameAnimationEvent[] = []
    this.tick(events, behaviorEvents, animationEvents, recordedInput)
    this.currentFrame = { ...this.currentFrame, alpha: 1, events, behaviorEvents, ...(this.sources.animations && { animationEvents }) }
    return this.currentFrame
  }

  /** Avoid redelivering the same animation and behavior events while a pending
   * transition holds the current tick. */
  private withoutEvents(): GameFrame {
    return { ...this.currentFrame, events: [], behaviorEvents: [], ...(this.sources.animations && { animationEvents: [] }) }
  }

  /** Consume a level request without claiming that the host loaded the level. */
  takeLevelRequest(): GameLevelRequest | undefined {
    if (this.currentFrame.breakpoint || this.currentFrame.flowRequest) return undefined
    const request = this.behavior?.takeLevelRequest()
    if (request) this.currentFrame = { ...this.currentFrame, levelRequest: undefined }
    return request
  }

  /** Release one committed Game Flow request. A debugger hit owns the tick
   * until an explicit Resume or Step clears it. The host handles transport. */
  takeFlowRequest(): GameBehaviorFlowRequest | undefined {
    if (this.currentFrame.breakpoint || this.ticking) return undefined
    const request = this.behavior?.takeFlowRequest()
    if (request) this.currentFrame = { ...this.currentFrame, flowRequest: undefined }
    return request
  }

  /** Release a completed breakpoint before the next explicit transport action. */
  private clearBreakpoint(): void {
    if (!this.currentFrame.breakpoint) return
    const { breakpoint, ...frame } = this.currentFrame
    void breakpoint
    this.currentFrame = frame
  }

  /** Resolve one tick from the latest held input and pending interaction
   * edges. Report the sampled hit only after all committed work is observable. */
  private tick(events: GameEvent[], behaviorEvents: GameBehaviorEvent[], animationEvents: GameAnimationEvent[],
    recordedInput?: GameActionTick): GameBehaviorDebugVisit | undefined {
    if (this.ticking) throw new Error('Game ticks cannot run reentrantly.')
    this.ticking = true
    try { return this.commitTick(events, behaviorEvents, animationEvents, recordedInput) }
    finally { this.ticking = false }
  }

  /** Update physics and behavior for the admitted tick before publishing its frame. */
  private commitTick(events: GameEvent[], behaviorEvents: GameBehaviorEvent[], animationEvents: GameAnimationEvent[],
    recordedInput?: GameActionTick): GameBehaviorDebugVisit | undefined {
    const tick = this.currentFrame.tick + 1
    if (recordedInput) {
      assertGameActionTick(recordedInput)
      if (recordedInput.tick !== tick) throw new Error(`Expected Game action tick ${tick}, received ${recordedInput.tick}.`)
    }
    const input = recordedInput?.sample ?? this.input.sample(tick)
    const clearGeneration = recordedInput?.clearGeneration ?? this.input.clearGeneration
    const hudCommands = this.hudInput.take(clearGeneration, recordedInput ? recordedInput.hudCommands ?? [] : undefined)
    const previousActors = this.currentFrame.actors
    const { player, sensors, movedIds } = this.prepared
    const behavior = this.behavior
    const tickEvents: GameEvent[] = []
    let targetId: string | undefined
    let actors = previousActors
    if (player) {
      const actor = previousActors[player.index]
      const solids = this.collisionBoxes()
      const movement: ReturnType<typeof moveAgainstBoxes> & { grounded?: boolean } = this.sideScroller
        ? this.sideScroller.move(actor, input, solids, tick, clearGeneration)
        : moveAgainstBoxes(actor, { x: input.x * player.speed / GAME_STEP_HZ, y: input.y * player.speed / GAME_STEP_HZ }, solids)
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
      const { grounded } = movement
      if (dx || dy || actor.velocity?.x || actor.velocity?.y || actor.grounded !== grounded) {
        const velocity = { x: dx * GAME_STEP_HZ, y: dy * GAME_STEP_HZ }
        actors = previousActors.map(other => {
          if (other.id === actor.id) return { ...other, ...movement.position, velocity, ...(grounded !== undefined && { grounded }) }
          return movedIds.has(other.id) ? { ...other, x: other.x + dx, y: other.y + dy } : other
        })
      }
    }
    const previousCamera2d = this.currentFrame.camera2d
    const camera2d = this.cameraTracker && previousCamera2d && player
      ? this.cameraTracker.advance(previousCamera2d, actors[player.index]) : previousCamera2d
    const animationStart = animationEvents.length
    actors = this.sources.animations?.sample(tick, actors, animationEvents, previousActors) ?? actors
    if (behavior) {
      const playerPose = player && actors[player.index]
      const behaviorStart = behaviorEvents.length
      behaviorEvents.push(...behavior.tick(tick, tickEvents, this.activeContacts, (id, enabled) => {
        const bounds = this.prepared.solidActors.get(id)
        if (!bounds) return 'The entity has no supported solid collider.'
        if (enabled && playerPose && strictlyInsideBox(bounds, playerPose)) return 'The player occupies the solid collider.'
        return undefined
      }, this.behaviorDebugger, this.sources.spatial?.points(tick, actors), this.assemblyMotion,
        this.sources.animations?.prepareIK.bind(this.sources.animations),
        animationEvents.length > animationStart ? animationEvents.slice(animationStart) : undefined,
        playerPose && { actorId: playerPose.id, commands: hudCommands }))
      this.hudInput.publish(behaviorEvents, behaviorStart, this.currentFrame.data)
      actors = this.appearance(actors, behavior)
      if (targetId && behavior.isConsumed(targetId)) targetId = undefined
    }
    events.push(...tickEvents)
    this.currentFrame = {
      ...this.currentFrame, tick, previousActors, actors, targetId,
      ...(this.cameraTracker && { previousCamera2d, camera2d }),
      health: behavior?.health, data: behavior?.data, levelRequest: behavior?.levelRequest,
      ...(this.hudInput.snapshot && { hudSignals: this.hudInput.snapshot }),
      ...(behavior?.flowRequest && { flowRequest: behavior.flowRequest }),
    }
    if (this.recordInput) this.recordInput({ tick, clearGeneration, sample: { ...input },
      ...(hudCommands.length && { hudCommands }) })
    return this.behaviorDebugger?.takeBreakpoint()
  }

  /** Reuse fixed geometry and apply runtime collider enablement at step boundaries. */
  private collisionBoxes(): typeof this.solids {
    const behavior = this.behavior
    if (!behavior) return this.solids
    const boxes = this.prepared.fixedSolids.slice()
    this.prepared.solidActors.forEach((box, id) => { if (behavior.isSolid(id)) boxes.push(box) })
    return boxes
  }

  /** Project committed behavior onto the render snapshot and keep actor order. */
  private appearance(actors: readonly GameActorFrame[], behavior: GameBehaviorRuntime): readonly GameActorFrame[] {
    const projected = actors.map((actor, index) => {
      const hidden = behavior.isConsumed(actor.id)
      const collider = behavior.isSolid(actor.id) ? this.prepared.actors[index].collider : undefined
      const door = behavior.doorPose(actor.id)
      const hingeAngleDegrees = behavior.hingeAngle(actor.id) ?? this.assemblyMotion?.hinge(actor.id)?.initialAngle
      if (actor.hidden === hidden && collider === actor.collider && door?.doorProgress === actor.doorProgress && hingeAngleDegrees === actor.hingeAngleDegrees) return actor
      return { ...actor, hidden, collider, ...door, hingeAngleDegrees }
    })
    return this.assemblyMotion?.apply(projected, id => behavior.hingeAngle(id)) ?? projected
  }
}
