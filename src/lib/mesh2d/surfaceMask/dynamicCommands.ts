import type { ChronoScene } from '../../types'
import { AssetIndex } from '../../asset/AssetIndex'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { makeSetModifierSettingsCmd } from '../../editor/modifiers/commands'
import { dynamicMeshBinding, dynamicMeshSourceKey, type DynamicMeshBakeRequest } from './dynamicBake'
import { makeDynamicMeshAsset, type DynamicMeshClip } from './dynamicMask'

/** Build a transient projection with one attached atlas asset. Source state
 * and the applied bake remain intact until the existing history command runs. */
export function previewDynamicMesh(scene: ChronoScene, request: DynamicMeshBakeRequest, id: string, clip: DynamicMeshClip): ChronoScene {
  const layer = scene.layers.find(item => item.id === request.layerId)
  if (!layer?.modifierStack) throw new Error('The Dynamic Mesh source no longer exists.')
  const asset = makeDynamicMeshAsset(id, layer.name + ' · Contact map', clip)
  return { ...scene, assets: [...scene.assets, asset], layers: scene.layers.map(item => item !== layer ? item : {
    ...layer, modifierStack: { ...layer.modifierStack!, modifiers: layer.modifierStack!.modifiers.map(row => row.id !== request.modifierId ? row : {
      ...row, settings: { ...row.settings, bakeAssetId: asset.id },
    }) },
  }) }
}

/** Attach the new asset and its specific modifier in a single undoable edit.
 * Refuse publication if source or document changed after preview. */
export function makeApplyDynamicMeshCommand(scene: ChronoScene, request: DynamicMeshBakeRequest, id: string, clip: DynamicMeshClip): EditorCommand {
  if (dynamicMeshSourceKey(scene, request) !== clip.sourceKey) throw new Error('Dynamic Mesh source changed before Apply.')
  const asset = makeDynamicMeshAsset(id, 'Dynamic Mesh · Contact map', clip)
  const staged = { ...scene, assets: [...scene.assets, asset] }
  let next = makeSetModifierSettingsCmd(staged, request.layerId, request.modifierId, { bakeAssetId: id }).execute(staged)
  const prior = dynamicMeshBinding(scene, request).assetId
  if (prior) {
    const references = new AssetIndex()
    references.build(next.layers)
    if (references.isOrphan(prior)) next = { ...next, assets: next.assets.filter(item => item.id !== prior) }
  }
  return {
    label: 'Apply Dynamic Mesh bake',
    execute(current) {
      if (current !== scene) throw new Error('Dynamic Mesh source changed before Apply.')
      return next
    },
    undo: () => scene,
  }
}
