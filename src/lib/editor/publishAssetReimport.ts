import { makeReimportAssetCmd } from '@/lib/editor/commands-reimport-asset'
import { makeApplyImageDocumentCmd } from '@/lib/asset/imageDocument/sceneAdapter'
import { acquireImageDocumentRaster } from '@/lib/asset/imageDocument/output'
import { imageDocumentAssetIds } from '@/lib/asset/imageDocument/validation'
import { assetSourcePool } from '@/lib/asset/sources'
import { modelAssetService } from '@/lib/model3d/resources/ModelAssetService'
import { IMAGE_DOCUMENT_LIMITS } from '@/lib/asset/imageDocument'
import type { Asset, ChronoScene } from '@/lib/types'
import type { EditorCommand } from './commands-keyframe'
import type { ImportResult } from '../import/types'
import { releaseImportSources } from '../import/resources/importSources'
import type { MediaFrameBridge } from '../render/media/types'
import type { ModelInventory } from '../model3d/content/types'

type Baseline = Pick<ModelInventory, 'revision' | 'nodes' | 'materials'>

/** Snapshot only the fields used by contentInstance. Do not borrow a native
 * tree, geometry, UV inventory or texture handles across the second decode. */
async function previousModel(asset: Asset, signal?: AbortSignal): Promise<Baseline> {
  const lease = await modelAssetService.acquire(asset, { signal })
  try {
    signal?.throwIfAborted()
    const inventory = lease.value.inventory
    if (!inventory) throw new Error('The original model has no inventory.')
    const { revision, nodes, materials } = inventory
    return structuredClone({ revision, nodes, materials })
  } finally { lease.release() }
}

/** Stage one replacement while the editor viewport yields its model pins.
 * Independent exports and other viewports retain their own pins. The loader
 * transfers its creator leases here. Publish must synchronously verify source
 * identity before adoption. Failure resumes the latest viewport demand. */
export async function publishAssetReimport<T>(scene: ChronoScene, target: Asset, load: () => Promise<ImportResult>,
  signal: AbortSignal | undefined, publish: (command: EditorCommand) => T, viewport?: MediaFrameBridge): Promise<T> {
  signal?.throwIfAborted()
  if (!scene.assets.includes(target)) throw new Error('The selected asset changed. Reopen Reimport.')
  const resume = target.type === 'model3d' ? viewport?.suspendModels?.() : undefined
  let replaced: string | undefined
  try {
    const before = target.type === 'model3d' ? await previousModel(target, signal) : undefined
    signal?.throwIfAborted()
    const result = await load()
    try {
      const output = await publishImported(scene, target, result, signal, publish, before)
      if (output !== false) replaced = target.url
      return output
    } finally { releaseImportSources(result) }
  } finally { resume?.(replaced) }
}

/** Revalidate the new source under its own lease before the synchronous
 * commit. Editable single-frame images keep their preview ID. */
async function publishImported<T>(scene: ChronoScene, target: Asset, result: ImportResult,
  signal: AbortSignal | undefined, publish: (command: EditorCommand) => T, before?: Baseline): Promise<T> {
  signal?.throwIfAborted()
  const fatal = result.errors.find(error => error.fatal)
  if (fatal) throw new Error(fatal.message)
  const asset = result.assets.length === 1 ? result.assets[0] : undefined
  if (!asset || asset.type !== target.type || (asset.type !== 'image' && asset.type !== 'model3d'))
    throw new Error('Choose a file of the same asset type.')
  if (asset.type === 'image' && (!asset.width || !asset.height || Math.max(asset.width, asset.height) > IMAGE_DOCUMENT_LIMITS.dimension))
    throw new Error('Choose a static image up to 4096 × 4096 pixels.')
  if (asset.type === 'model3d') {
    const after = await modelAssetService.acquire(asset, { signal })
    try {
      const inventory = after.value.inventory
      if (!before || !inventory || after.value.isExplicitEmptyScene) throw new Error('Choose a GLB or glTF model with geometry.')
      signal?.throwIfAborted()
      return publish(makeReimportAssetCmd(scene, target, asset, { before, after: inventory }))
    } finally { after.release() }
  }
  if (target.editableImage) {
    const document = target.editableImage
    const ids = imageDocumentAssetIds(document)
    const [id] = ids
    if (ids.length !== 1 || document.frames.length !== 1 || scene.assets.find(source => source.id === id)?.type !== 'image')
      throw new Error('This texture needs a single bitmap source for Reimport. Update its layers in Texture Edit.')
    const dependency = { ...asset, id }
    const raster = await acquireImageDocumentRaster(document, [dependency], { signal })
    try {
      signal?.throwIfAborted()
      const { blob } = raster.value
      const output = assetSourcePool.create(blob)
      try {
        const apply = makeApplyImageDocumentCmd(scene, document, [dependency], output.url, blob.size, { replaceId: target.id })
        return publish({ ...apply.command, label: 'Reimport texture source', execute(current) {
          const next = apply.command.execute(current)
          return { ...next, assets: next.assets.map(item => item.id === target.id ? { ...item,
            metadata: { ...target.metadata, ...item.metadata, reimported: true } } : item) }
        } })
      } finally { output.release() }
    } finally { raster.release() }
  }
  return publish(makeReimportAssetCmd(scene, target, asset))
}
