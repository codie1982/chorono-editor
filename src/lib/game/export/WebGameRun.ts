import type { GamePackageContent } from './packageFormat'
import { createGameLevelSession } from '../runtime/createGameLevelSession'
import type { GameSession } from '../runtime'
import { GameAudioPlayback } from '../render/GameAudioPlayback'
import type { WebGameCanvas } from '../render/WebGameCanvas'
import type { GameCheckpointSnapshot } from '../save'

/** Own one playable world for the static host. Candidate session and visuals
 * are admitted before replacing the old world. Only checkpoint data survives
 * across worlds, while clocks, controls and sound nodes are world-scoped. */
export class WebGameRun {
  private current?: GameSession
  private audio?: GameAudioPlayback
  private levelId?: string
  private spawnId?: string
  private elapsedTicks = 0
  private consumed = new Set<string>()

  constructor(private readonly content: GamePackageContent, private readonly canvas: WebGameCanvas,
    private readonly report: (message: string) => void) {}

  get session(): GameSession | undefined { return this.current }
  get canCheckpoint(): boolean { return !!this.current && !!this.spawnId }

  /** Start at the entry level, or restore an explicit committed checkpoint. */
  start(checkpoint?: GameCheckpointSnapshot): void {
    const level = this.content.project.levels.find(candidate => candidate.id === (checkpoint?.levelId ?? this.content.entryLevelId))
    if (!level) throw new Error('The starting level is missing.')
    const health = checkpoint?.progress.health
    this.open(level.id, checkpoint?.spawnId ?? level.spawns[0]?.id, typeof health === 'number' ? health : undefined,
      new Set(checkpoint?.consumed), checkpoint?.tick ?? 0)
    void this.audio?.unlock().catch(error => this.report(String(error)))
  }

  /** Process fixed-step output, including the one staged world change that may
   * be requested at a completed tick. A failed candidate preserves play. */
  advance(delta: number): void {
    const session = this.current
    if (!session) return
    const frame = session.advance(delta)
    for (const event of frame.behaviorEvents) {
      if (event.kind === 'hint') this.report(event.text)
      else if (event.kind === 'fault') this.report(event.message)
    }
    for (const event of frame.behaviorEvents) if (event.kind === 'sound') {
      const owner = this.audio
      void owner?.play(event.assetId).catch(error => { if (this.audio === owner) this.report(String(error)) })
    }
    const request = session.takeLevelRequest()
    if (request) {
      try {
        const consumed = new Set([...Array.from(this.consumed), ...session.consumedEntityIds])
        this.open(request.levelId, request.spawnId, frame.health, consumed, this.elapsedTicks + frame.tick)
      } catch (error) {
        this.report(`Could not enter the next level. ${String(error)}`)
      }
    }
    this.canvas.draw(this.current!.frame)
  }

  /** Snapshot at the current committed tick. The named spawn is the restore
   * position. Progress stores only health and consumed persistent identities. */
  checkpoint(): GameCheckpointSnapshot | undefined {
    const session = this.current
    if (!session || !this.levelId || !this.spawnId) return
    return {
      version: 1, gameId: this.content.id, levelId: this.levelId, spawnId: this.spawnId,
      tick: this.elapsedTicks + session.frame.tick, progress: { health: session.frame.health ?? 100 },
      consumed: Array.from(new Set([...Array.from(this.consumed), ...session.consumedEntityIds])),
    }
  }

  /** Dispose all world-owned resources. A later host must create a new run. */
  dispose(): void {
    this.current?.stop()
    this.current = undefined
    this.audio?.dispose()
    this.audio = undefined
    this.canvas.dispose()
  }

  /** Create a paused candidate and publish it only after canvas staging. */
  private open(levelId: string, spawnId: string | undefined, health: number | undefined, consumed: Set<string>, tick: number): void {
    const candidate = createGameLevelSession(this.content.project, levelId, { spawnId, health, consumed: Array.from(consumed) })
    try { this.canvas.load(candidate.frame) }
    catch (error) { candidate.stop(); throw error }
    this.current?.stop()
    this.audio?.dispose()
    this.audio = new GameAudioPlayback(this.content.audio)
    this.current = candidate
    this.levelId = levelId
    this.spawnId = spawnId
    this.consumed = consumed
    this.elapsedTicks = tick
    candidate.play()
    this.report(this.content.project.levels.find(level => level.id === levelId)!.name)
  }
}
