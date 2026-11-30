import type { Asset } from '@/lib/types'
import { type ResourceAllocator } from '@/lib/resources/budget'
import { BoundedBinaryReader, type BinaryInputReader } from '@/lib/resources/io'
import { cancelledJobError, SharedPreparationQueue, type JobExecutor } from '@/lib/resources/jobs'
import { ResidentResourceCache } from '@/lib/resources/residency'
import { assetSourcePool } from '@/lib/asset/sources'
import type { ResourceLease } from '@/lib/resources/residency'

export interface BinaryClipAssetOptions {
  readonly budget?: ResourceAllocator
  readonly maxBytes?: number
  readonly maxEntries?: number
  readonly maxIdleMs?: number
  readonly maxConcurrent?: number
  readonly maxQueued?: number
  readonly executor?: JobExecutor
  readonly reader?: BinaryInputReader
  readonly fetcher?: typeof fetch
}

export interface BinaryClipDefinition<T> {
  readonly type: Asset['type']
  readonly label: string
  readonly maxBytes: number
  /** Worst-case decode working set, including input/string/channel copies. */
  readonly peakMultiplier: number
  decode(buffer: ArrayBuffer): T | Promise<T>
  bytes(value: T): number
}

/** Shared source-pin, bounded-read, decode/admission and cancellation owner for binary clips. Codec implementations preserve their distinct schemas. */
export class BinaryClipAssetService<T> {
  private readonly cache: ResidentResourceCache<T>
  private readonly queue: SharedPreparationQueue<ResourceLease<T>>
  private readonly reader: BinaryInputReader
  private readonly fetcher: typeof fetch
  private disposed = false

  constructor(private readonly definition: BinaryClipDefinition<T>, options: BinaryClipAssetOptions = {}) {
    const maxBytes = options.maxBytes ?? definition.maxBytes
    this.cache = new ResidentResourceCache({
      category: 'derived', label: definition.label, maxBytes,
      maxEntries: options.maxEntries ?? 64, maxIdleMs: options.maxIdleMs,
      budget: options.budget,
      dispose: () => undefined,
    })
    this.reader = options.reader ?? new BoundedBinaryReader({ maxBytes: Math.min(maxBytes, definition.maxBytes), budget: options.budget })
    // Browser fetch is a Web IDL method and some runtimes reject calls whose
    // receiver is the service instance. Bind both the platform implementation
    // and injected compatible implementations to the global platform object.
    this.fetcher = (options.fetcher ?? globalThis.fetch).bind(globalThis)
    this.queue = new SharedPreparationQueue({
      concurrency: options.maxConcurrent ?? 2,
      maxQueued: options.maxQueued ?? 64,
      executor: options.executor,
      label: definition.label,
      release: lease => lease.release(),
      discard: (key, lease) => { this.cache.invalidate(key, lease.value); lease.release() },
    })
  }

  /** Acquires one decoded clip using asset URL as immutable source identity. */
  async acquire(asset: Asset, options: { signal?: AbortSignal } = {}): Promise<ResourceLease<T>> {
    this.check(options.signal)
    if (asset.type !== this.definition.type) throw new TypeError(`Expected a ${this.definition.type} asset`)
    if (!asset.url) throw new TypeError('Binary clip source URL is empty')
    const key = JSON.stringify([this.definition.type, asset.url])
    const cached = this.cache.acquire(key)
    if (cached) return cached
    return this.queue.request(
      key,
      signal => this.prepare(asset.url, key, signal),
      lease => lease.retain(),
      options.signal,
      () => { const source = assetSourcePool.retainUrls([asset.url]); return () => source.release() },
    )
  }

  clear(): void { this.queue.forget(); this.cache.clear() }
  clearIdle(): void { this.cache.clearIdle() }
  cancelPending(): void { this.queue.cancelAll(); this.cache.clear() }
  dispose(): void { this.disposed = true; this.queue.dispose(); this.cache.clear() }
  getSnapshot() { return { pendingCount: this.queue.size, preparation: this.queue.getSnapshot(), residency: this.cache.getSnapshot() } }

  private async prepare(url: string, key: string, signal: AbortSignal): Promise<ResourceLease<T>> {
    this.check(signal)
    const response = await this.fetcher(url, { signal })
    const input = await this.reader.readResponse(response, { signal })
    let ticket: ReturnType<typeof this.cache.reserve> | undefined
    let clip: T | undefined, admitted = false
    try {
      ticket = this.cache.reserve(Math.max(1, input.byteLength * this.definition.peakMultiplier + (this.definition.peakMultiplier > 1 ? 65536 : 0)))
      this.check(signal)
      clip = await this.definition.decode(input.buffer)
      this.check(signal)
      const lease = this.cache.admit(key, clip, Math.max(1, this.definition.bytes(clip)), ticket, url)
      admitted = true
      return lease
    } finally {
      input.release()
      if (!admitted && ticket) {
        if (clip !== undefined) this.cache.discard(clip, ticket, url)
        else ticket.release()
      }
    }
  }

  private check(signal?: AbortSignal): void {
    if (this.disposed) throw new Error('Binary clip asset service is disposed')
    if (signal?.aborted) throw cancelledJobError()
  }
}
