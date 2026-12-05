import { assetSourcePool } from '@/lib/asset/sources'
import type { Asset } from '@/lib/types'

/** Adopt an encoded simulation preview into the existing portable asset
 * owner. The creator retains one lease until synchronous editor publication
 * can hand ownership to the document/history. */
export function createSimulationPlaybackAsset(
  preview: { withEncodedBytes<T>(consume: (bytes: ArrayBuffer) => T): T },
  input: { readonly assetId: string; readonly name: string },
  format: { readonly extension: string; readonly mime: string; readonly type: Asset['type']; readonly tag: string; readonly notes: string },
): { asset: Asset; release(): void } {
  if (!input.assetId || !input.name.trim()) throw new Error('A simulation bake needs an asset ID and name.')
  const name = input.name.endsWith(format.extension) ? input.name : input.name + format.extension
  const blob = preview.withEncodedBytes(bytes => new Blob([bytes], { type: format.mime }))
  const source = assetSourcePool.create(blob)
  return { asset: { id: input.assetId, name, type: format.type, url: source.url,
    storage: { mode: 'external', originalFileName: name }, runtime: { objectUrl: source.url },
    metadata: { filesize: blob.size, tags: [format.tag, 'physics', 'bake'], notes: format.notes } },
  release: () => source.release() }
}
