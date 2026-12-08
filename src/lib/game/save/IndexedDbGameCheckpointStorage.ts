import type { GameCheckpointChange, GameCheckpointStorage } from './GameCheckpointStore'

const SLOT_STORE = 'slots'

/** Browser and Chromium-player adapter. Strict read/write transactions commit
 * the generation and both envelopes together, including between separate tabs
 * sharing this origin. The caller owns this connection and closes it with the
 * runtime host. No editor recovery data or network service is used. */
export class IndexedDbGameCheckpointStorage implements GameCheckpointStorage {
  private connection?: Promise<IDBDatabase>
  private readonly active = new Set<IDBTransaction>()
  private closed = false

  constructor(private readonly factory: IDBFactory | undefined, private readonly database = 'chorono-game-checkpoints-v1') {}

  /** Open one lazy connection and release a late or invalidated open result. */
  private open(): Promise<IDBDatabase> {
    if (this.closed) return Promise.reject(new Error('Game checkpoint storage is closed.'))
    if (!this.factory) return Promise.reject(new Error('Game checkpoint storage is unavailable.'))
    if (this.connection) return this.connection
    const factory = this.factory
    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(this.database, 1)
      let expired = false
      const failed = (error: unknown) => { expired = true; clearTimeout(timer); reject(error) }
      const timer = setTimeout(() => failed(new Error('Game checkpoint storage did not open.')), 5000)
      request.onupgradeneeded = () => {
        if (this.closed || expired) { request.transaction?.abort(); return }
        request.result.createObjectStore(SLOT_STORE)
      }
      request.onerror = () => failed(request.error)
      request.onblocked = () => failed(new Error('Game checkpoint storage is blocked by another tab.'))
      request.onsuccess = () => {
        const db = request.result
        clearTimeout(timer)
        if (this.closed || expired) { db.close(); reject(new Error('Game checkpoint storage is closed or timed out.')); return }
        db.onversionchange = () => { db.close(); if (this.connection === pending) this.connection = undefined }
        resolve(db)
      }
    })
    this.connection = pending
    void pending.catch(() => { if (this.connection === pending) this.connection = undefined })
    return pending
  }

  /** Borrow one detached structured clone at a consistent transaction boundary. */
  read(key: string, signal?: AbortSignal): Promise<unknown> {
    return this.run(key, 'readonly', result => ({ result }), signal)
  }

  /** Run the callback synchronously while the write lock is held. Resolve only
   * after IndexedDB reports completion, so quota/abort never reports success. */
  transact<T>(key: string, change: (previous: unknown) => GameCheckpointChange<T>, signal?: AbortSignal): Promise<T> {
    return this.run(key, 'readwrite', change, signal)
  }

  /** Keep transaction handlers and cancellation attached until settlement. */
  private async run<T>(key: string, mode: 'readonly' | 'readwrite', change: (previous: unknown) => GameCheckpointChange<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    const db = await this.open()
    signal?.throwIfAborted()
    if (this.closed) throw new Error('Game checkpoint storage is closed.')
    const tx = db.transaction(SLOT_STORE, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
    this.active.add(tx)
    return new Promise((resolve, reject) => {
      let result: T
      let failure: unknown
      const abort = () => { try { tx.abort() } catch { /* The transaction has already settled. */ } }
      const finish = () => { this.active.delete(tx); signal?.removeEventListener('abort', abort) }
      tx.oncomplete = () => { finish(); resolve(result) }
      tx.onabort = () => { finish(); reject(failure ?? signal?.reason ?? tx.error ?? new Error('Game checkpoint transaction was cancelled.')) }
      signal?.addEventListener('abort', abort, { once: true })
      const slots = tx.objectStore(SLOT_STORE)
      const request = slots.get(key)
      request.onsuccess = () => {
        try {
          const updated = change(request.result)
          result = updated.result
          if (updated.next !== undefined) slots.put(updated.next, key)
        } catch (error) { failure = error; abort() }
      }
    })
  }

  /** Cancel active transactions and close the connection once it exists. */
  close(): void {
    this.closed = true
    for (const tx of Array.from(this.active)) try { tx.abort() } catch { /* Already settled. */ }
    void this.connection?.then(db => db.close(), () => {})
  }
}
