import type { Asset, ChronoScene } from '../../types'
import { AssetIndex } from '../AssetIndex'
import { isProjectModelAsset } from '../../model3d/source/projectModelScenes'
import { makeDeleteAssetCmd, makeImportAssetsCmd } from '../../editor/commands-import'
import { resolveCopyName } from '../../editor/documentName'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { imageId } from './operations'

/** Admit the two image asset formats exposed in the gallery. */
function galleryImage(scene: ChronoScene, id: string): Asset {
  const asset = scene.assets.find(item => item.id === id)
  if (!asset || asset.type !== 'image' && asset.type !== 'spriteSheet') throw new Error('The image is no longer in this collection.')
  return asset
}

/** Rename both gallery and recipe while preserving the IDs used by consumers. */
export function makeRenameGalleryImageCmd(source: ChronoScene, id: string, value: string): EditorCommand {
  const asset = galleryImage(source, id)
  const name = value.normalize('NFC').trim()
  if (!name || name.length > 80 || /[\x00-\x1f\x7f-\x9f]/.test(name)) throw new Error('Enter a document name between 1 and 80 characters.')
  if (source.assets.some(item => item.id !== id && item.name.normalize('NFC').trim().toLowerCase() === name.toLowerCase()))
    throw new Error('An asset already uses this name.')
  const renamed = { ...asset, name, ...(asset.editableImage ? { editableImage: { ...asset.editableImage, name } } : {}) }
  return {
    label: 'Rename image',
    execute(scene) {
      if (scene !== source) throw new Error('The image collection changed. Try again.')
      return { ...scene, assets: scene.assets.map(item => item === asset ? renamed : item) }
    },
    undo: () => source,
  }
}

/** Copy an image recipe under independent asset and document IDs. Source
 * paint dependencies and immutable flattened preview bytes can be shared. */
export function makeDuplicateGalleryImageCmd(source: ChronoScene, id: string): EditorCommand {
  const original = galleryImage(source, id)
  const name = resolveCopyName(original.name, source.assets.map(asset => asset.name))
  const { runtime, ...data } = original
  const copy: Asset = { ...structuredClone(data), id: imageId(), name,
    ...(runtime?.objectUrl ? { runtime: { objectUrl: runtime.objectUrl } } : {}) }
  if (copy.editableImage) copy.editableImage = { ...copy.editableImage, id: imageId(), name }
  return makeImportAssetsCmd([copy], [], 'Duplicate image')
}

/** Check current layer, background, recipe and standalone 3D source ownership
 * across all supplied scenes before building an ordinary asset removal. */
export function makeDeleteGalleryImageCmd(source: ChronoScene, id: string, otherScenes: readonly ChronoScene[] = []): EditorCommand {
  galleryImage(source, id)
  const index = new AssetIndex()
  for (const scene of [source, ...otherScenes]) {
    index.build(scene.layers, scene.composition, scene.assets)
    if (!index.isOrphan(id) || isProjectModelAsset(scene, id))
      throw new Error('This image is used in a scene or by another image. Remove those references first.')
  }
  const remove = makeDeleteAssetCmd(id, [], source)
  return {
    label: remove.label,
    execute(scene) {
      if (scene !== source) throw new Error('The image collection changed. Try again.')
      const next = remove.execute(scene)
      return {
        ...next,
        ...(next.assetCollections ? { assetCollections: next.assetCollections.map(collection => collection.assetIds.includes(id)
          ? { ...collection, assetIds: collection.assetIds.filter(assetId => assetId !== id) } : collection) } : {}),
      }
    },
    undo: () => source,
  }
}
