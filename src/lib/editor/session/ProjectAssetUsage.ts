import { AssetIndex } from '../../asset/AssetIndex'
import { projectModelAssetIds } from '../../model3d/source/projectModelScenes'
import { modelAssetIds } from '../../model3d/content/modelContent'
import type { HistoryState } from '../history'
import { INITIAL_2D_SCENE_ID, withProjectReimportedAssets } from './Project2DWorkspace'

/** Collect direct consumers in the committed project, excluding Undo snapshots.
 * A layer id is local to its 2D scene. Read project models once from the live
 * library. Resolve inactive images as on activation without opening a scene.
 * This is a dependency report, never permission to remove an asset. */
export function projectAssetUsage(history: HistoryState, assetId: string) {
  const active = history.present
  const scenes2D: { id: string; layerIds: string[]; background: boolean }[] = []
  const imageDocuments = new Set<string>()
  const inactiveBindings: string[] = []
  const index = new AssetIndex()
  const entries = history.workspace2D?.scenes ?? [{ id: INITIAL_2D_SCENE_ID }]
  for (const entry of entries) {
    const scene = entry.history ? withProjectReimportedAssets(entry.history.present, active.assets) : active
    index.build(scene.layers, scene.composition, scene.assets)
    for (const id of index.getSourceDocumentOwners(assetId)) imageDocuments.add(id)
    const layerIds = index.getLayerIds(assetId)
    const background = index.hasCompositionReference(assetId)
    if (layerIds.length || background) scenes2D.push({ id: entry.id, layerIds, background })
    if (entry.history && scene.layers.some(layer => layer.model3d?.content && modelAssetIds(layer.model3d).includes(assetId))) {
      inactiveBindings.push(entry.id)
    }
  }
  const models3D = (active.projectModelScenes ?? []).filter(model => projectModelAssetIds(model).includes(assetId))
    .map(model => model.id)
  const referenced = !!(scenes2D.length || models3D.length || imageDocuments.size)
  return { scenes2D, models3D, imageDocuments: Array.from(imageDocuments), inactiveBindings, referenced }
}
