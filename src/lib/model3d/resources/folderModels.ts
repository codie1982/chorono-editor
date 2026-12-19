import type { Asset } from '../../types'
import type { ResourceAllocator } from '../../resources/budget'
import { BoundedBinaryReader } from '../../resources/io'
import { modelLimits } from '../../resources/modelLimits'
import { MAX_MODEL_BYTES, readProjectModelDocument } from '../source/readModelDocument'

export type StoreModel = (digest: string, bytes: Uint8Array) => Promise<void>

/** Stage large local GLBs and library dependencies one at a time. The
 * returned map replaces source URLs only in the serialized history. Existing
 * small blob imports retain portable embedding. Never fetch remote URLs. */
export async function folderModels(assets: Asset[], store: StoreModel, budget: ResourceAllocator, signal?: AbortSignal) {
  const urls = new Map<string, string>()
  const reader = new BoundedBinaryReader({ maxBytes: modelLimits.folderInput, budget })
  for (const asset of assets) {
    if (asset.type !== 'model3d' || urls.has(asset.url)) continue
    const library = /^\/api\/model3d\/library\/([a-f0-9]{64})$/.exec(asset.url)
    if (!library && !(asset.url.startsWith('blob:') && (asset.metadata?.filesize ?? 0) > MAX_MODEL_BYTES)) continue
    signal?.throwIfAborted()
    const response = await fetch(asset.url, { signal })
    const input = await reader.readResponse(response, { signal })
    try {
      readProjectModelDocument(input.buffer)
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input.buffer))
      const digest = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
      if (library && library[1] !== digest) throw Error('Library content changed before save.')
      signal?.throwIfAborted()
      await store(digest, new Uint8Array(input.buffer))
      signal?.throwIfAborted()
      urls.set(asset.url, 'chorono-model:' + digest)
    } finally { input.release() }
  }
  return urls
}
