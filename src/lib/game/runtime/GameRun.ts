import type { GameCheckpointSnapshot } from '../save/checkpoint'
import type { GameBehaviorExecutable } from '../behavior/engine'
import type { GameBehaviorFlowRequest } from '../behavior'
import type { GameInputMap } from '../input/gameInputMap'
import { resolveGameLaunch } from '../setup/gameLaunch'
import { gameSettingsFor } from '../setup/gameSettings'
import { dispatchGameFlowTransport, type GameFlowTransportAction } from '../setup/gameFlowTransport'
import type { GameProjectSourceV1 } from '../types'
import { createGameLevelEntrySession, createGameLevelSession } from './createGameLevelSession'
import type { GameInput } from './GameInput'
import type { GameActionTick } from './gameActionTick'
import type { GameCameraDesign, GameFrame, GameSession } from './GameSession'

export type GameRunState = 'ready' | 'paused' | 'playing' | 'disposed'
type GameRunOperation = 'load' | 'pause' | 'resume' | 'step'

/** Report an invalid host command with its actual state and required state. */
export class GameLifecycleError extends Error {
  readonly code = 'invalid-game-lifecycle' as const

  constructor(readonly operation: GameRunOperation, readonly state: GameRunState, readonly expected: GameRunState) {
    super(`Game cannot ${operation} while ${state}. Expected ${expected}.`)
    this.name = 'GameLifecycleError'
  }
}

/** One world's audio resources. Stop disposes voices and any pending decode. */
export interface GameRunAudio {
  unlock(): Promise<void>
  play(assetId: string): Promise<void>
  dispose(): void
}

/** A borrowed renderer and a factory for distinct world-owned audio ports.
 * load stages visuals atomically. clear releases the active world's visuals
 * and leaves the borrowed renderer available for a later load. */
export interface GameRunPorts {
  readonly behavior?: GameBehaviorExecutable
  readonly renderer: {
    load(frame: GameFrame): void
    draw(frame: GameFrame): void
    clear(): void
  }
  createAudio(): GameRunAudio
  report(message: string): void
  /** Optional committed gameplay capture. The host owns recording retention. */
  recordInput?(record: GameActionTick, globalTick: number, levelId: string): void
}

interface World {
  readonly session: GameSession
  readonly audio: GameRunAudio
  readonly levelId: string
  readonly spawnId?: string
  readonly elapsedTicks: number
  readonly consumed: ReadonlySet<string>
}

/** Own a single active standalone world and admit candidates before switching.
 * The host drives elapsed milliseconds and writes to the current world's input.
 * Source, DOM bindings and presentation scheduling remain with the caller.
 * Pausing and stopping clear input. Only checkpoint fields cross worlds. */
export class GameRun {
  private world?: World
  private readonly inputMap?: GameInputMap
  private readonly cameraDesign: GameCameraDesign
  private disposed = false

  constructor(private readonly project: GameProjectSourceV1, private readonly gameId: string,
    private readonly ports: GameRunPorts) {
    const settings = gameSettingsFor(project.games.find(game => game.id === gameId))
    this.inputMap = settings.input
    this.cameraDesign = { width: settings.display.width, height: settings.display.height }
  }

  get state(): GameRunState {
    if (this.disposed) return 'disposed'
    if (!this.world) return 'ready'
    return this.world.session.isPaused ? 'paused' : 'playing'
  }

  get frame(): GameFrame | undefined { return this.world?.session.frame }
  get input(): GameInput | undefined { return this.world?.session.input }
  get canCheckpoint(): boolean { return !!this.world?.spawnId }

  /** Prepare a paused entry or a checkpoint already validated by storage.
   * Failed admission leaves the runner ready for another load. */
  load(checkpoint?: GameCheckpointSnapshot): void {
    this.requireState('load', 'ready')
    if (checkpoint) {
      const { levelId, spawnId, progress, consumed, tick, gameId } = checkpoint
      if (gameId !== this.gameId) throw new Error('Checkpoint belongs to another Game.')
      const session = createGameLevelSession(this.project, levelId, {
        spawnId, health: typeof progress.health === 'number' ? progress.health : undefined, consumed,
      }, this.ports.behavior, this.inputMap, this.cameraDesign)
      this.open({ session, levelId, spawnId, consumed: new Set(consumed), elapsedTicks: tick })
      return
    }
    const { level } = resolveGameLaunch(this.project, { gameId: this.gameId })
    const { session, spawnId } = createGameLevelEntrySession(this.project, level.id, this.ports.behavior, this.inputMap, this.cameraDesign)
    this.open({ session, levelId: level.id, spawnId, consumed: new Set(), elapsedTicks: 0 })
  }

  /** Resume a loaded world. Browser hosts call this from the start gesture. */
  resume(): void {
    this.requireState('resume', 'paused')
    const world = this.world!
    const { session, audio } = world
    session.play()
    void audio.unlock().catch(error => { if (this.world?.audio === audio) this.ports.report(String(error)) })
    this.transition(world)
  }

  /** Freeze the complete tick and clear the current world's pending input. */
  pause(): void {
    this.requireState('pause', 'playing')
    const { session } = this.world!
    session.pause()
    this.ports.renderer.draw(session.frame)
  }

  /** Route a user or authored Game Flow action while this run owns a live
   * world. Resume releases stale input before activating any pending level. */
  requestFlowAction(action: GameFlowTransportAction): boolean {
    return dispatchGameFlowTransport(action, this.state, {
      pause: () => this.pause(),
      resume: () => {
        this.input?.clear()
        this.resume()
      },
    })
  }

  /** Advance and present one complete tick at a paused world boundary. */
  step(): void {
    this.requireState('step', 'paused')
    const world = this.world!
    this.present(world, world.session.step(), false)
  }

  /** Consume nonnegative elapsed wall milliseconds. Return the graph's
   * committed request only when the run entered authored Pause this frame. */
  advance(delta: number): GameBehaviorFlowRequest | undefined {
    const world = this.world
    if (!world || world.session.isPaused) return
    return this.present(world, world.session.advance(delta), true)
  }

  /** Capture committed progress. The named spawn supplies the restore position. */
  checkpoint(): GameCheckpointSnapshot | undefined {
    const world = this.world
    if (!world?.spawnId) return
    const { session, levelId, spawnId, elapsedTicks } = world
    return {
      version: 1, gameId: this.gameId, levelId, spawnId, tick: elapsedTicks + session.frame.tick,
      progress: { health: session.frame.health ?? 100 },
      consumed: Array.from(this.consumedFor(world)),
    }
  }

  /** Release exactly one loaded world, then accept another load on this run. */
  stop(): void {
    const world = this.world
    if (!world) return
    this.world = undefined
    try { this.release(world) }
    finally { this.ports.renderer.clear() }
  }

  /** Permanently close the run. The host retains the borrowed renderer. */
  dispose(): void {
    this.disposed = true
    this.stop()
  }

  /** Publish events once, then resolve Pause before considering a same-tick
   * level request. Step consumes Flow while remaining in debugger transport. */
  private present(world: World, frame: GameFrame, playing: boolean): GameBehaviorFlowRequest | undefined {
    const { session, audio } = world
    for (const event of frame.behaviorEvents) {
      if (event.kind === 'hint') this.ports.report(event.text)
      else if (event.kind === 'fault') this.ports.report(event.message)
    }
    for (const event of frame.behaviorEvents) if (event.kind === 'sound') {
      void audio.play(event.assetId).catch(error => { if (this.world?.audio === audio) this.ports.report(String(error)) })
    }
    if (this.world !== world) return
    const flow = session.takeFlowRequest()
    if (playing && flow?.tick === frame.tick && this.requestFlowAction(flow.action)) return flow
    this.transition(world)
    if (this.world) this.ports.renderer.draw(this.world.session.frame)
  }

  /** Admit the queued level, if any. Flow Pause keeps this request in the
   * old world until explicit Resume, which drains it before another tick. */
  private transition(world: World): void {
    const { session } = world
    const frame = session.frame
    const request = session.takeLevelRequest()
    if (request) {
      try {
        const consumed = this.consumedFor(world)
        const candidate = createGameLevelSession(this.project, request.levelId, {
          spawnId: request.spawnId, health: frame.health, consumed: Array.from(consumed),
        }, this.ports.behavior, this.inputMap, this.cameraDesign)
        this.open({
          session: candidate, levelId: request.levelId, spawnId: request.spawnId,
          elapsedTicks: world.elapsedTicks + frame.tick, consumed,
        }, !session.isPaused)
      } catch (error) { this.ports.report(`Could not enter the next level. ${String(error)}`) }
    }
  }

  /** Carry forward distinct consumed entity IDs in first-consumption order. */
  private consumedFor(world: World): Set<string> {
    const consumed = new Set(world.consumed)
    world.session.consumedEntityIds.forEach(id => consumed.add(id))
    return consumed
  }

  /** Keep the previous world until the candidate audio and visual set are ready. */
  private open(candidate: Omit<World, 'audio'>, playing = false): void {
    let audio: GameRunAudio | undefined
    try {
      audio = this.ports.createAudio()
      this.ports.renderer.load(candidate.session.frame)
    } catch (error) {
      candidate.session.stop()
      audio?.dispose()
      throw error
    }
    const previous = this.world
    this.world = { ...candidate, audio }
    if (this.ports.recordInput) candidate.session.setInputRecorder(input => {
      this.ports.recordInput?.(input, candidate.elapsedTicks + input.tick, candidate.levelId)
    })
    if (playing) candidate.session.play()
    if (previous) this.release(previous)
    this.ports.report(this.project.levels.find(level => level.id === candidate.levelId)!.name)
  }

  /** Release world resources that are distinct from the renderer's staged set. */
  private release(world: World): void {
    try { world.session.stop() }
    finally { world.audio.dispose() }
  }

  /** Reject unsupported commands before acquiring resources or progressing time. */
  private requireState(operation: GameRunOperation, expected: GameRunState): void {
    const state = this.state
    if (state !== expected) throw new GameLifecycleError(operation, state, expected)
  }
}
