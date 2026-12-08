import { GAME_CHECKPOINT_SLOTS, type GameCheckpointLoadResult, type GameCheckpointSnapshot, type GameCheckpointStore } from '../save'

type CheckpointSlot = (typeof GAME_CHECKPOINT_SLOTS)[number]['id']

/** Own one selected slot and its last verified generation for the Player UI.
 * Revision tickets keep a slow read from publishing into a different slot.
 * The host owns the store, lifecycle signal and game world. */
export class GamePlayerCheckpointSlots {
  private revision = 0
  private selected: CheckpointSlot = GAME_CHECKPOINT_SLOTS[0].id
  private observed?: GameCheckpointLoadResult
  private reading = false
  private writing = false
  private failed = false

  constructor(private readonly store: GameCheckpointStore | undefined, private readonly lifetime: AbortSignal,
    private readonly update: () => void) {}

  get slot(): CheckpointSlot { return this.selected }
  get busy(): boolean { return this.reading || this.writing }
  get canChangeSlot(): boolean { return !this.writing }
  get available(): boolean { return !!this.store }
  get snapshot(): GameCheckpointSnapshot | undefined { return this.observed?.status === 'ready' ? this.observed.snapshot : undefined }
  get previousSnapshot(): GameCheckpointSnapshot | undefined { return this.observed?.status === 'recovered' ? this.observed.snapshot : undefined }
  get canSave(): boolean { return !this.busy && (this.observed?.status === 'ready' || this.observed?.status === 'empty') }

  /** Present the selected slot's state even when no world has been loaded. */
  get message(): string {
    if (!this.store || this.failed) return 'Saved game storage is unavailable.'
    if (this.reading) return 'Checking for a saved game…'
    switch (this.observed?.status) {
      case 'ready': return 'Continue is available.'
      case 'recovered': return 'The saved game is damaged. Recover Previous to use the last verified save.'
      case 'empty': return 'No saved game.'
      case 'corrupt': return 'The saved game is damaged.'
      case 'incompatible': return 'The saved game no longer matches this project.'
      case 'unsupported': return 'The saved game requires a newer player.'
      default: return 'Checking for a saved game…'
    }
  }

  /** Change the visible slot without mutating either slot's stored data. */
  async select(value: string): Promise<void> {
    const next = GAME_CHECKPOINT_SLOTS.find(slot => slot.id === value)
    if (!next || this.writing || next.id === this.selected) return
    this.selected = next.id
    this.observed = undefined
    await this.refresh()
  }

  /** Re-read the current slot for a menu refresh or Continue activation. A
   * cancelled load never publishes an old verification result. */
  async refresh(signal: AbortSignal = this.lifetime): Promise<void> {
    if (!this.store || signal.aborted) return
    const revision = ++this.revision
    this.reading = true
    this.failed = false
    this.update()
    try {
      const observed = await this.store.load(this.selected, signal)
      if (revision === this.revision && !signal.aborted) this.observed = observed
    } catch {
      if (revision === this.revision && !signal.aborted) { this.observed = undefined; this.failed = true }
    } finally {
      if (revision === this.revision) { this.reading = false; if (!this.lifetime.aborted) this.update() }
    }
  }

  /** Write the immutable committed tick into the selected verified generation. */
  async save(snapshot: GameCheckpointSnapshot): Promise<string | undefined> {
    if (!this.store || !this.canSave || this.observed === undefined) return
    this.writing = true
    this.update()
    try {
      const result = await this.store.save(this.selected, snapshot, this.observed.generation, this.lifetime)
      await this.refresh()
      return result.status === 'saved' ? 'Checkpoint saved.' : `Checkpoint ${result.status}.`
    } finally { this.writing = false; if (!this.lifetime.aborted) this.update() }
  }

  /** Promote a still-verified backup with the damaged head's generation guard. */
  async recover(): Promise<string | undefined> {
    if (!this.store || this.busy || this.observed?.status !== 'recovered') return
    this.writing = true
    this.update()
    try {
      const result = await this.store.recoverPrevious(this.selected, this.observed.generation, this.lifetime)
      await this.refresh()
      return result.status === 'saved' ? 'Previous checkpoint recovered.' : `Checkpoint recovery ${result.status}.`
    } finally { this.writing = false; if (!this.lifetime.aborted) this.update() }
  }
}
