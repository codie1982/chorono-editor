import type { Layer } from '../types'
import type { Asset } from '../asset/types'
import { assertProjectModelScenes, projectModelCopyName, supportsProjectModelAsset, validateProjectModelName, type ProjectModelAssetGroup, type ProjectModelScene } from '../model3d/source/projectModelScenes'
import { makeImportAssetsCmd } from './commands-import'
import type { EditorCommand } from './commands-keyframe'
import { assertModelRenderSettings, defaultModelRenderSettings, type ModelRenderSettings } from '../model3d/renderSettings/modelRenderSettings'
import { withoutModelParticlePlayback } from '../model3d/simulation/modelPlaybackAssets'

export type ProjectModelFrame = Pick<ModelRenderSettings, 'width' | 'height'>

/** Adopt the universal model import's assets and editable payload together.
 * A new scene's optional render frame is validated in pixels before adoption.
 * The imported box geometry is discarded and the 2D layers stay untouched. */
export function makeImportProjectModelCmd(owner: Layer | undefined, assets: Asset[], sceneName?: string, frame?: ProjectModelFrame): EditorCommand {
  if (owner?.type !== 'model3d' || !owner.model3d) throw new Error('Choose a GLB or glTF model for the 3D workspace.')
  const name = owner.name.replace(/\.(gltf|glb)$/i, '').trim() || owner.name
  const render = frame && { ...(owner.model3d.render ?? defaultModelRenderSettings()), width: frame.width, height: frame.height }
  if (render) assertModelRenderSettings(render)
  const model = { id: owner.id, name: sceneName ?? name, model3d: render ? { ...owner.model3d, render } : owner.model3d }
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

/** Copy editable scene source and organizer links. Private clips keep their
 * serialized content root. Linked assets keep their IDs. Applied particle
 * generations stay with their original model owner. */
export function makeDuplicateProjectModelCmd(id: string, copyId: string): EditorCommand {
  return {
    label: 'Duplicate 3D scene',
    execute(scene) {
      const models = scene.projectModelScenes ?? []
      const index = models.findIndex(item => item.id === id)
      if (index < 0) throw new Error('The 3D scene is no longer in this project.')
      // Match the native project organizer's 3D scene limit.
      if (models.length >= 1000) throw new Error('A folder project supports up to 1000 3D scenes.')
      const model = models[index]
      const copy = { ...structuredClone(model), id: copyId, name: projectModelCopyName(models, model.name) }
      copy.model3d = withoutModelParticlePlayback(copy.model3d)
      const next = { ...scene, projectModelScenes: [...models.slice(0, index + 1), copy, ...models.slice(index + 1)] }
      assertProjectModelScenes(next)
      return next
    },
    undo: scene => ({ ...scene, projectModelScenes: scene.projectModelScenes?.filter(item => item.id !== copyId) }),
  }
}

/** Remove the scene entry in one Undo step. Restore its original order and
 * source on Undo. Global assets remain available to the rest of the project. */
export function makeRemoveProjectModelCmd(id: string): EditorCommand {
  let previous: ProjectModelScene | undefined
  let index = -1
  return {
    label: 'Remove 3D scene',
    execute(scene) {
      const models = scene.projectModelScenes ?? []
      index = models.findIndex(item => item.id === id)
      if (index < 0) throw new Error('The 3D scene is no longer in this project.')
      previous = models[index]
      return { ...scene, projectModelScenes: [...models.slice(0, index), ...models.slice(index + 1)] }
    },
    undo(scene) {
      if (!previous) return scene
      const models = scene.projectModelScenes ?? []
      return { ...scene, projectModelScenes: [...models.slice(0, index), previous, ...models.slice(index)] }
    },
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
