import type { GameProjectSourceV1 } from '../types'
import {
  checkpointSha256, decodeCheckpoint, encodeCheckpoint, isCheckpointCompatible, isCheckpointId, normalizeCheckpoint,
  type CheckpointHash, type CheckpointIssue, type DecodedCheckpoint, type GameCheckpointRecord, type GameCheckpointScope,
  type GameCheckpointSnapshot,
} from './checkpoint'

/** One atomic slot record. Issued generations can exceed the committed one
 * after interruption. Only current and the last verified backup are retained. */
export interface GameCheckpointSlotRecord {
  readonly issuedGeneration: number
  readonly committedGeneration: number
  readonly current?: GameCheckpointRecord
  readonly backup?: GameCheckpointRecord
}

export interface GameCheckpointChange<T> { readonly result: T; readonly next?: GameCheckpointSlotRecord }

/** Platform port for consistent reads and serial read-modify-write on a slot.
 * Transact may retry the pure update with a newer record after a concurrent
 * commit. Rejection or cancellation before publication leaves the prior
 * commit intact. An absent `next` performs no write. */
export interface GameCheckpointStorage {
  read(key: string, signal?: AbortSignal): Promise<unknown>
  transact<T>(key: string, change: (previous: unknown) => GameCheckpointChange<T>, signal?: AbortSignal): Promise<T>
}

export type GameCheckpointLoadResult = { status: 'empty' | CheckpointIssue; generation: number }
  | { status: 'ready' | 'recovered'; generation: number; snapshotGeneration: number; snapshot: GameCheckpointSnapshot }

export type GameCheckpointSaveResult = { status: 'saved' | 'conflict' | 'superseded' | 'no-backup' | CheckpointIssue; generation: number }
type Admission = { status: 'reserved'; generation: number } | GameCheckpointSaveResult

const EMPTY_SLOT: GameCheckpointSlotRecord = { issuedGeneration: 0, committedGeneration: 0 }

/** Validate the slot header independently of payload integrity so generation
 * tokens are never reset after a damaged or interrupted write. */
export function readCheckpointSlot(value: unknown): GameCheckpointSlotRecord | null {
  if (value === undefined) return EMPTY_SLOT
  const slot = value as GameCheckpointSlotRecord
  if (!slot || !Number.isSafeInteger(slot.committedGeneration) || !Number.isSafeInteger(slot.issuedGeneration)
    || slot.committedGeneration < 0 || slot.issuedGeneration < slot.committedGeneration
    || (slot.committedGeneration === 0 && (slot.current !== undefined || slot.backup !== undefined))) return null
  return slot
}

/** Owns checkpoint semantics within one project/game/preview scope. Callers
 * capture the immutable committed tick and pass the observed generation. This
 * service holds no mutable simulation or database resource. Concurrent storage
 * users share the storage port and cannot silently replace an observed commit. */
export class GameCheckpointStore {
  private readonly prefix: string
  private readonly gameId: string

  constructor(private readonly storage: GameCheckpointStorage, scope: GameCheckpointScope,
    private readonly project: GameProjectSourceV1, private readonly hash: CheckpointHash = checkpointSha256) {
    if (!['player', 'preview'].includes(scope.namespace) || !isCheckpointId(scope.projectId) || !isCheckpointId(scope.gameId)) {
      throw new Error('Invalid checkpoint scope.')
    }
    this.prefix = `${scope.namespace}:${scope.projectId}:${scope.gameId}`
    this.gameId = scope.gameId
  }

  /** Read a complete snapshot without mutating the slot or a live world. A
   * recovered backup still reports the authoritative head's generation as the
   * CAS token. Unsupported or unresolved snapshots remain available on disk. */
  async load(slotId: string, signal?: AbortSignal): Promise<GameCheckpointLoadResult> {
    signal?.throwIfAborted()
    const key = this.slotKey(slotId)
    const slot = readCheckpointSlot(await this.storage.read(key, signal))
    if (!slot) return { status: 'corrupt', generation: 0 }
    const generation = slot.committedGeneration
    if (generation === 0) return { status: 'empty', generation }
    const recovered = await this.readVerified(slot, key)
    signal?.throwIfAborted()
    if (recovered.status !== 'valid') return { status: recovered.status, generation }
    const snapshotGeneration = recovered.record.generation
    return { status: snapshotGeneration === generation ? 'ready' : 'recovered', generation, snapshotGeneration, snapshot: recovered.snapshot }
  }

  /** Promote the verified backup after explicit recovery. A damaged head is
   * replaced only if the caller observed the same committed generation. The
   * prior verified checkpoint stays available if publication is interrupted. */
  async recoverPrevious(slotId: string, expectedGeneration: number, signal?: AbortSignal): Promise<GameCheckpointSaveResult> {
    if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0) throw new Error('Invalid expected checkpoint generation.')
    const result = await this.load(slotId, signal)
    if (result.generation !== expectedGeneration) return { status: 'conflict', generation: result.generation }
    if (result.status === 'recovered') return this.save(slotId, result.snapshot, expectedGeneration, signal)
    return { status: result.status === 'ready' || result.status === 'empty' ? 'no-backup' : result.status, generation: result.generation }
  }

  /** Reserve a generation before asynchronous hashing, then publish only if
   * the expected committed generation still matches. `superseded` means a
   * higher generation completed first. A conflict retains the user's newer
   * snapshot in memory so the caller can deliberately retry or choose a slot. */
  async save(slotId: string, input: GameCheckpointSnapshot, expectedGeneration: number, signal?: AbortSignal): Promise<GameCheckpointSaveResult> {
    signal?.throwIfAborted()
    const key = this.slotKey(slotId)
    if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0) throw new Error('Invalid expected checkpoint generation.')
    const snapshot = normalizeCheckpoint(input)
    if (!isCheckpointCompatible(snapshot, this.gameId, this.project)) return { status: 'incompatible', generation: expectedGeneration }
    const payload = JSON.stringify(snapshot)
    let backup: GameCheckpointRecord | undefined
    if (expectedGeneration > 0) {
      const observed = readCheckpointSlot(await this.storage.read(key, signal))
      if (!observed) return { status: 'corrupt', generation: 0 }
      if (observed.committedGeneration !== expectedGeneration) return { status: 'conflict', generation: observed.committedGeneration }
      const previous = await this.readVerified(observed, key)
      if (previous.status !== 'valid') return { status: previous.status, generation: expectedGeneration }
      backup = previous.record
    }
    signal?.throwIfAborted()
    const admitted = await this.storage.transact<Admission>(key, value => {
      const previous = readCheckpointSlot(value)
      if (!previous) return { result: { status: 'corrupt', generation: 0 } }
      if (previous.committedGeneration !== expectedGeneration) return { result: { status: 'conflict', generation: previous.committedGeneration } }
      if (previous.issuedGeneration >= Number.MAX_SAFE_INTEGER) throw new Error('Checkpoint generation capacity exceeded.')
      const issuedGeneration = previous.issuedGeneration + 1
      return { result: { status: 'reserved', generation: issuedGeneration }, next: { ...previous, issuedGeneration } }
    }, signal)
    if (admitted.status !== 'reserved') return admitted
    signal?.throwIfAborted()

    const record = await encodeCheckpoint(key, admitted.generation, payload, this.hash)
    signal?.throwIfAborted()
    return this.storage.transact<GameCheckpointSaveResult>(key, value => {
      const latest = readCheckpointSlot(value)
      if (!latest || latest.issuedGeneration < record.generation) return { result: { status: 'corrupt', generation: 0 } }
      const generation = latest.committedGeneration
      if (record.generation <= generation) return { result: { status: 'superseded', generation } }
      if (generation !== expectedGeneration) return { result: { status: 'conflict', generation } }
      return {
        result: { status: 'saved', generation: record.generation },
        next: { issuedGeneration: latest.issuedGeneration, committedGeneration: record.generation, current: record, backup },
      }
    }, signal)
  }

  /** Form an unambiguous key from validated, separator-free IDs. */
  private slotKey(slotId: string): string {
    if (!isCheckpointId(slotId)) throw new Error('Invalid checkpoint slot ID.')
    return `${this.prefix}:${slotId}`
  }

  /** Recover only from a damaged head. New or unresolved source is a distinct
   * compatibility outcome so an older backup cannot silently downgrade it. */
  private async readVerified(slot: GameCheckpointSlotRecord, key: string): Promise<DecodedCheckpoint> {
    let decoded = await decodeCheckpoint(slot.current, key, slot.committedGeneration, this.hash)
    if (decoded.status === 'corrupt' && slot.backup && slot.backup.generation < slot.committedGeneration) {
      decoded = await decodeCheckpoint(slot.backup, key, slot.backup.generation, this.hash)
    }
    if (decoded.status === 'valid' && !isCheckpointCompatible(decoded.snapshot, this.gameId, this.project)) return { status: 'incompatible' }
    return decoded
  }
}
