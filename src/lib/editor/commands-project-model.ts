import type { Layer } from '../types'
import type { Asset } from '../asset/types'
import { assertProjectModelScenes, supportsProjectModelAsset, validateProjectModelName, type ProjectModelAssetGroup, type ProjectModelScene } from '../model3d/source/projectModelScenes'
import { makeImportAssetsCmd } from './commands-import'
import type { EditorCommand } from './commands-keyframe'

/** Adopt the universal model import's assets and editable payload together.
 * The imported box geometry is discarded and the 2D layers stay untouched. */
export function makeImportProjectModelCmd(owner: Layer | undefined, assets: Asset[], sceneName?: string): EditorCommand {
  if (owner?.type !== 'model3d' || !owner.model3d) throw new Error('Choose a GLB or glTF model for the 3D workspace.')
  const name = owner.name.replace(/\.(gltf|glb)$/i, '').trim() || owner.name
  const model = { id: owner.id, name: sceneName ?? name, model3d: owner.model3d }
  const addAssets = makeImportAssetsCmd(assets, [])
  return {
    label: `${sceneName !== undefined ? 'Create' : 'Import'} 3D scene ${model.name}`,
    execute(scene) {
      const record = sceneName === undefined ? model : { ...model, name: validateProjectModelName(scene, sceneName) }
      const next = { ...addAssets.execute(scene), layers: scene.layers,
        projectModelScenes: [...(scene.projectModelScenes ?? []), record] }
      assertProjectModelScenes(next)
      return next
    },
    undo: scene => ({ ...addAssets.undo(scene), layers: scene.layers,
      projectModelScenes: scene.projectModelScenes?.filter(item => item.id !== model.id) }),
  }
}

/** Rename the project record in one Undo step. Assets, clip roots and folder
 * identity stay tied to the stable scene ID. */
export function makeRenameProjectModelCmd(id: string, value: string): EditorCommand {
  let previousName: string | undefined
  return {
    label: 'Rename 3D scene',
    execute(scene) {
      const model = scene.projectModelScenes?.find(item => item.id === id)
      if (!model) throw new Error('The 3D scene is no longer in this project.')
      const name = validateProjectModelName(scene, value, id)
      previousName = model.name
      return name === model.name ? scene : { ...scene, projectModelScenes: scene.projectModelScenes!.map(item => item === model ? { ...item, name } : item) }
    },
    undo: scene => previousName === undefined ? scene : { ...scene,
      projectModelScenes: scene.projectModelScenes?.map(item => item.id === id ? { ...item, name: previousName! } : item) },
  }
}

/** Assign or remove a scene-local asset link. Optional imported source bytes
 * and their link commit together. Removing a link preserves the project asset
 * and any references from other folders, scenes or compositions. */
export function makeProjectModelAssetCmd(sceneId: string, group: ProjectModelAssetGroup, assetId: string, link: boolean, imported?: Asset): EditorCommand {
  let previous: ProjectModelScene | undefined
  const insert = imported && makeImportAssetsCmd([imported], [])
  return {
    label: link ? 'Add asset to 3D scene' : 'Remove asset from 3D scene',
    execute(scene) {
      const model = scene.projectModelScenes?.find(item => item.id === sceneId)
      if (!model) throw new Error('The 3D scene is no longer in this project.')
      const ids = model.assetGroups?.[group] ?? []
      if (ids.includes(assetId) === link) return scene
      const source = insert?.execute(scene) ?? scene
      const asset = source.assets.find(item => item.id === assetId)
      if (link && (!asset || !supportsProjectModelAsset(group, asset))) throw new Error('Choose a file that matches this asset folder.')
      previous = model
      const assetGroups = { ...model.assetGroups, [group]: link ? [...ids, assetId] : ids.filter(id => id !== assetId) }
      return { ...source, layers: scene.layers, projectModelScenes: scene.projectModelScenes!.map(item => item === model ? { ...item, assetGroups } : item) }
    },
    undo(scene) {
      if (!previous) return scene
      const source = insert?.undo(scene) ?? scene
      return { ...source, layers: scene.layers, projectModelScenes: scene.projectModelScenes?.map(item => item.id === sceneId ? previous! : item) }
    },
  }
}
