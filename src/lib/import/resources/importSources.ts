import { assetSourcePool, type AssetSourceLease } from '../../asset/sources'
import type { ImportResult } from '../types'

// Runtime ownership never enters ImportResult JSON or serialized command data.
const owned = new WeakMap<ImportResult, AssetSourceLease[]>()

/** Attach creator leases to a completed result without touching serialized data. */
function attach(result: ImportResult, leases: AssetSourceLease[]): ImportResult {
  owned.set(result, [...owned.get(result) ?? [], ...leases])
  return result
}

/** Release a completed/rejected import's creator ownership after commit or
 * discard. Document adoption already transfers the creator lease, so old callers
 * committing through the editor do not keep a hidden second source owner. An
 * independent preview/job must hold its own source lease before this call. */
export function releaseImportSources(result: ImportResult): void {
  const leases = owned.get(result)
  owned.delete(result); leases?.forEach(lease => lease.release())
}

/** Create one owned original URL and attach runtime-only creator ownership to
 * the result. Sync/async construction failures release it. The public result
 * shape and sync GIF builder contract are preserved; no source Blob is copied.
 * Consumers releaseImportSources after committing/discarding the result. */
export function withImportSource(blob: Blob, build: (url: string) => Promise<ImportResult>): Promise<ImportResult>
export function withImportSource(blob: Blob, build: (url: string) => ImportResult): ImportResult
export function withImportSource(blob: Blob,
  build: (url: string) => ImportResult | Promise<ImportResult>): ImportResult | Promise<ImportResult> {
  const lease = assetSourcePool.create(blob)
  const complete = (result: ImportResult) => attach(result, [lease])
  const fail = (error: unknown): never => { lease.release(); throw error }
  try {
    const result = build(lease.url)
    if ('then' in result) return result.then(complete, fail)
    return complete(result)
  } catch (error) { return fail(error) }
}

/** Open original Blob sources as a document is prepared. A rejected or
 * cancelled builder releases every partial source before propagating its error.
 * On success the caller adopts/discards all sources with the same result. */
export async function withImportSourceSet(build: (add: (blob: Blob) => string) => Promise<ImportResult>): Promise<ImportResult> {
  const leases: AssetSourceLease[] = []
  try {
    return attach(await build(blob => {
      const lease = assetSourcePool.create(blob)
      leases.push(lease)
      return lease.url
    }), leases)
  } catch (error) {
    leases.forEach(lease => lease.release())
    throw error
  }
}
