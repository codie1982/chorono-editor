import type { Asset } from '../../../types'
import { sequenceManifest } from './manifest'
import { sequencePng } from './reader'

export type ReuseMedia = (kind: 'model' | 'frame', hashes: string[]) => Promise<void>

/** Bound the IPC workload and check cancellation between verified batches. */
export async function reuseBatches(reuse: ReuseMedia, kind: 'model' | 'frame', hashes: string[], signal?: AbortSignal) {
  for (let i = 0; i < hashes.length; i += 256) {
    signal?.throwIfAborted()
    await reuse(kind, hashes.slice(i, i + 256))
    signal?.throwIfAborted()
  }
}

export type StoreFrame = ((digest:string, bytes:Uint8Array)=>Promise<void>) & {
  /** Only a hint. The broker checks availability again before publication. */
  stored?: (digest: string) => boolean
}

/** Stage immutable PNGs from current and historical sequences before a folder
 * revision is published. Retain one frame in flight, and never alter the
 * active editor's URLs, selection, leases or history snapshots. */
export async function folderSequences(assets:Asset[],store:StoreFrame,signal:AbortSignal,reuse?:ReuseMedia) {
  const urls=new Map<string,string>()
  const seen=new Set<string>()
  const existing: string[] = []
  for(const asset of assets) {
    if(asset.type!=='modelRenderSequence')continue
    const m=sequenceManifest(asset)
    for(let index=0;index<m.entries.length;index++){
      const entry=m.entries[index]
      signal.throwIfAborted()
      if(seen.has(entry.sha256))continue
      if (reuse && (store.stored?.(entry.sha256) || /^chorono-sequence:[a-f0-9]{64}$/.test(asset.url))) {
        existing.push(entry.sha256)
        seen.add(entry.sha256)
        continue
      }
      const png=await sequencePng(asset,index,signal)
      const bytes=new Uint8Array(await png.arrayBuffer())
      signal.throwIfAborted()
      await store(entry.sha256,bytes)
      seen.add(entry.sha256)
    }
    signal.throwIfAborted()
    const bytes=new TextEncoder().encode(m.entries.map(e=>e.sha256).join(''))
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
    urls.set(asset.url,'chorono-sequence:'+Array.from(hash,n=>n.toString(16).padStart(2,'0')).join(''))
  }
  if (reuse) await reuseBatches(reuse, 'frame', existing, signal)
  return urls
}
