import type { Asset } from '../../../types'
import { sequenceManifest } from './manifest'
import { sequencePng } from './reader'

export type StoreFrame = (digest:string, bytes:Uint8Array)=>Promise<void>

/** Stage immutable PNGs from current and historical sequences before a folder
 * revision is published. Retain one frame in flight, and never alter the
 * active editor's URLs, selection, leases or history snapshots. */
export async function folderSequences(assets:Asset[],store:StoreFrame,signal:AbortSignal) {
  const urls=new Map<string,string>()
  const seen=new Set<string>()
  for(const asset of assets) {
    if(asset.type!=='modelRenderSequence')continue
    const m=sequenceManifest(asset)
    for(let index=0;index<m.entries.length;index++){
      const entry=m.entries[index]
      signal.throwIfAborted()
      if(seen.has(entry.sha256))continue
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
  return urls
}
