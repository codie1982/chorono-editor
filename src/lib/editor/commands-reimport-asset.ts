import type { Asset, ChronoScene } from '../types'
import type { ModelInventory } from '../model3d/content/types'
import { reimportModelAsset } from '../model3d/source/reimportModelAsset'
import type { EditorCommand } from './commands-keyframe'

/** Adopt a validated file as the current revision of the same project asset.
 * Old source URLs remain owned by normal editor history. All current model
 * owners are revised together or publication fails before touching source. */
export function makeReimportAssetCmd(scene: ChronoScene, previous: Asset, imported: Asset,
  inventories?: { before: Pick<ModelInventory, 'revision' | 'nodes' | 'materials'>; after: ModelInventory }): EditorCommand {
  if (previous.type !== imported.type || !scene.assets.includes(previous)) throw new Error('The selected asset changed. Reopen Reimport.')
  if (previous.editableImage) throw new Error('Use the Texture Edit source to refresh this layered image.')
  if (previous.type === 'model3d' && !inventories) throw new Error('Both 3D file revisions must be validated.')
  const rebind = inventories && ((data: NonNullable<ChronoScene['layers'][number]['model3d']>) =>
    reimportModelAsset(data, previous.id, inventories.before, inventories.after))
  const asset: Asset = { ...previous, ...imported, id: previous.id, name: previous.name,
    metadata: { ...previous.metadata, ...imported.metadata, tags: previous.metadata?.tags ?? imported.metadata?.tags, reimported: true } }
  const layers = rebind ? scene.layers.map(layer => {
    const next = layer.model3d && rebind(layer.model3d)
    return next && next !== layer.model3d ? { ...layer, model3d: next } : layer
  }) : scene.layers
  const models = rebind ? scene.projectModelScenes?.map(model => {
    const next = rebind(model.model3d)
    return next === model.model3d ? model : { ...model, model3d: next }
  }) : scene.projectModelScenes
  const next = { ...scene, layers, projectModelScenes: models,
    assets: scene.assets.map(candidate => candidate === previous ? asset : candidate) }
  return { label: 'Reimport asset', execute(current) {
    if (current !== scene) throw new Error('The project changed before Reimport could finish.')
    return next
  }, undo: () => scene }
}
