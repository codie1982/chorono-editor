import { projectModelAssetIds } from '../../model3d/source/projectModelScenes'
import { modelAssetIds } from '../../model3d/content/modelContent'
import { modelTextureAssetIds } from '../../model3d/texture/modelTextureSets'
import type { HistoryState } from '../history'
import { INITIAL_2D_SCENE_ID } from './Project2DWorkspace'

/** A boxed model and a standalone model share asset IDs, not a live scene.
 * Report precisely the shared sources across committed canvases, once per box.
 * Removing the standalone record leaves these independent consumers intact. */
export function projectModelUsage(history: HistoryState, id: string) {
  const model = history.present.projectModelScenes?.find(item => item.id === id)
  if (!model) throw new Error('Unknown project 3D scene.')
  const assets = new Set(projectModelAssetIds(model))
  const entries = history.workspace2D?.scenes ?? [{ id: INITIAL_2D_SCENE_ID }]
  const boxes = entries.flatMap(entry => {
    const scene = entry.history?.present ?? history.present
    return scene.layers.flatMap(layer => {
      if (!layer.model3d) return []
      const ids = new Set([...modelAssetIds(layer.model3d), ...modelTextureAssetIds(layer.model3d)])
      const assetIds = Array.from(ids).filter(key => assets.has(key))
      return assetIds.length ? [{ sceneId: entry.id, sceneName: scene.composition.id,
        layerId: layer.id, name: layer.name, assetIds }] : []
    })
  })
  return { id, assetIds: Array.from(assets), folders: model.assetGroups ?? {}, boxes }
}
