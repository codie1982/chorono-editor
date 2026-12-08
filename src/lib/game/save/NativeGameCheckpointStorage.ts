import { checkpointSha256, decodeCheckpoint } from './checkpoint'
import { readCheckpointSlot, type GameCheckpointChange, type GameCheckpointSlotRecord, type GameCheckpointStorage } from './GameCheckpointStore'
import { IndexedDbGameCheckpointStorage } from './IndexedDbGameCheckpointStorage'

interface NativeCheckpointRead {
  readonly revision: string | null
  readonly record?: unknown
}

interface NativeCheckpointPort {
  read(key: string): Promise<NativeCheckpointRead>
  compareAndSwap(key: string, expectedRevision: string | null, record: GameCheckpointSlotRecord): Promise<boolean>
}

type CheckpointHost = Pick<Window, 'indexedDB'> & { readonly choronoGameCheckpoints?: NativeCheckpointPort }

/** Select the authenticated desktop preload when present. Browser previews and
 * web builds use strict IndexedDB transactions under their respective origins. */
export function createGameCheckpointStorage(host: CheckpointHost = window): GameCheckpointStorage & { close(): void } {
  const indexedDb = new IndexedDbGameCheckpointStorage(host.indexedDB)
  return host.choronoGameCheckpoints ? new NativeGameCheckpointStorage(host.choronoGameCheckpoints, indexedDb) : indexedDb
}

/** Bridge a pure slot update to the native file owner's compare-and-swap. The
 * main process serializes file publications. Each renderer owns only its
 * bridge and legacy IndexedDB connection. An admitted write can finish after
 * the renderer stops, and a stale revision can never replace a newer one. */
export class NativeGameCheckpointStorage implements GameCheckpointStorage {
  private closed = false

  constructor(private readonly port: NativeCheckpointPort,
    private readonly legacy: Pick<GameCheckpointStorage, 'read'> & { close(): void }) {}

  /** Borrow a verified-transport record from disk, migrating one previous
   * IndexedDB record on demand when this exact native slot does not yet exist. */
  async read(key: string, signal?: AbortSignal): Promise<unknown> {
    return (await this.readCurrent(key, signal)).record
  }

  /** Retry only on a concurrent publication. Respect cancellation before
   * IPC sends a write, after which the native owner retains the outcome. */
  async transact<T>(key: string, change: (previous: unknown) => GameCheckpointChange<T>, signal?: AbortSignal): Promise<T> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const current = await this.readCurrent(key, signal)
      const updated = change(current.record)
      if (!updated.next) return updated.result
      if (current.legacyOnly) throw new Error('The previous checkpoint cannot be imported safely.')
      this.requireOpen(signal)
      if (await this.port.compareAndSwap(key, current.revision, updated.next)) return updated.result
    }
    throw new Error('The checkpoint changed repeatedly. Try again.')
  }

  /** Release the previous browser storage without closing the main-process file owner. */
  close(): void {
    this.closed = true
    this.legacy.close()
  }

  /** Revalidate after each asynchronous boundary before admitting the next operation. */
  private requireOpen(signal?: AbortSignal): void {
    signal?.throwIfAborted()
    if (this.closed) throw new Error('Game checkpoint storage is closed.')
  }

  /** Keep a legacy record intact when it is unsupported or lacks a verified
   * generation. Valid legacy records use the same scoped checksums as files. */
  private async readCurrent(key: string, signal?: AbortSignal): Promise<NativeCheckpointRead & { legacyOnly?: boolean }> {
    this.requireOpen(signal)
    const native = await this.port.read(key)
    this.requireOpen(signal)
    if (native.revision !== null) return native

    const raw = await this.legacy.read(key, signal).catch(() => undefined)
    this.requireOpen(signal)
    if (raw === undefined) return native
    const previous = readCheckpointSlot(raw)
    if (previous && !previous.committedGeneration) return native
    if (!previous) return { ...native, record: raw, legacyOnly: true }

    const current = await decodeCheckpoint(previous.current, key, previous.committedGeneration, checkpointSha256)
    if (current.status === 'unsupported') return { ...native, record: raw, legacyOnly: true }
    const backup = previous.backup && previous.backup.generation < previous.committedGeneration
      ? await decodeCheckpoint(previous.backup, key, previous.backup.generation, checkpointSha256) : undefined
    if (current.status !== 'valid' && backup?.status !== 'valid') return { ...native, record: raw, legacyOnly: true }

    const migration = { issuedGeneration: previous.issuedGeneration, committedGeneration: previous.committedGeneration,
      ...(current.status === 'valid' && { current: current.record }), ...(backup?.status === 'valid' && { backup: backup.record }) }
    this.requireOpen(signal)
    await this.port.compareAndSwap(key, null, migration)
    this.requireOpen(signal)
    const migrated = await this.port.read(key)
    this.requireOpen(signal)
    return migrated
  }
}
