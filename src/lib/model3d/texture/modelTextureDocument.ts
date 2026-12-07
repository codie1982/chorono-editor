import type { Asset } from '../../asset/types'
import { imageDocumentAssetIds } from '../../asset/imageDocument/validation'
import type { Model3DData } from '../types'
import { modelParticlePlaybackAssetIds } from '../simulation/modelSimulation'
import { modelUvTextureAssetIds } from '../uv/uvTextureAssets'
import { explicitModelBaseColorImage, modelTextureAssetIds } from './modelTextureSets'

/** Image sources reachable through material input assignments and UV links. Image
 * operations sample preview bitmaps so this walk only follows source edges of
 * linked documents. No assets are changed. */
export function modelTextureDocumentAssetIds(model: Model3DData, assets: readonly Asset[]): Set<string> {
  const index = new Map(assets.map(asset => [asset.id, asset]))
  const linked = modelUvTextureAssetIds(model)
  for (const set of model.textureSets?.sets ?? []) {
    for (const image of Object.values(set.images)) if (image) linked.add(image)
    const image = explicitModelBaseColorImage(set)
    if (image) linked.add(image)
  }
  const used = new Set(linked)
  for (const id of Array.from(linked)) {
    const document = index.get(id)?.editableImage
    if (document) for (const dependency of imageDocumentAssetIds(document)) used.add(dependency)
  }
  return used
}

/** Release superseded generated sources from the current draft only. Preserve
 * particle playback linked by the same model draft during texture edits.
 * Borrowed project assets stay immutable and history owns prior asset leases. */
export function retainDraftTextureAssets(model: Model3DData, assets: Asset[], borrowed: readonly Asset[]): Asset[] {
  if (assets.length <= borrowed.length) return assets
  const required = modelTextureDocumentAssetIds(model, assets)
  for (const id of modelTextureAssetIds(model)) required.add(id)
  for (const id of modelParticlePlaybackAssetIds(model)) required.add(id)
  const retained = assets.slice(borrowed.length).filter(asset => required.has(asset.id))
  return retained.length === assets.length - borrowed.length ? assets : [...assets.slice(0, borrowed.length), ...retained]
}
