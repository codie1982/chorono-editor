import type { Asset, ChronoScene, Layer } from '../../types'
import type { Model3DData } from '../types'
import { assertModelClipOwnership } from '../animation/modelClipOwnership'
import { modelAssetIds } from '../content/modelContent'
import { assertModelTextureImages, modelTextureAssetIds } from '../texture/modelTextureSets'
import { modelParticlePlaybackAssetIds } from '../simulation/modelSimulation'
import { newModelLayer, validateModel } from './modelDefaults'

/** Project-owned 3D source. It shares the asset library and preserves its
 * private clips, cameras and geometry without a layer in the 2D composition. */
export interface ProjectModelScene {
  id: string
  name: string
  model3d: Model3DData
  /** Optional organization of shared project assets by their role in this scene. */
  assetGroups?: Partial<Record<ProjectModelAssetGroup, string[]>>
}

export const PROJECT_MODEL_ASSET_GROUPS = { models: 'Models', textures: 'Textures', images: 'Images' } as const
export type ProjectModelAssetGroup = keyof typeof PROJECT_MODEL_ASSET_GROUPS
const NAME_LENGTH = 80
const NAME_CONTROLS = /[\x00-\x1f\x7f-\x9f]/

/** Fold scene names for comparisons while preserving their display case. */
function projectModelNameKey(name: string): string {
  return name.normalize('NFC').trim().toLowerCase()
}

/** Normalize a display name before authoring. Folder and clip identities use IDs. */
export function validateProjectModelName(source: ChronoScene, value: string, exceptId?: string): string {
  const name = value.normalize('NFC').trim()
  if (!name || name.length > NAME_LENGTH || NAME_CONTROLS.test(name))
    throw new Error(`Enter a scene name between 1 and ${NAME_LENGTH} characters.`)
  if (source.projectModelScenes?.some(model => model.id !== exceptId && projectModelNameKey(model.name) === name.toLowerCase()))
    throw new Error('A 3D scene already uses this name.')
  return name
}

/** Pick an unused, valid copy name including for old imported filenames. */
export function projectModelCopyName(models: readonly ProjectModelScene[], name: string): string {
  const names = new Set(models.map(model => projectModelNameKey(model.name)))
  const base = name.normalize('NFC').replace(new RegExp(NAME_CONTROLS.source, 'g'), '').trim() || '3D Scene'
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? ' Copy' : ` Copy ${number}`
    const prefix = base.slice(0, NAME_LENGTH - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
    const candidate = prefix + suffix
    if (!names.has(projectModelNameKey(candidate))) return candidate
  }
}

/** The organizer admits assets that match their selected group. Texture assets
 * are images with a scene-local role, independent of global asset types. */
export function supportsProjectModelAsset(group: ProjectModelAssetGroup, asset: Asset): boolean {
  if (group === 'models') return asset.type === 'model3d'
  return asset.type === 'image' || group === 'images' && (asset.type === 'gif' || asset.type === 'svg')
}

/** Include actual source model dependencies alongside explicitly organized models. */
export function projectModelGroupAssets(model: ProjectModelScene, group: ProjectModelAssetGroup): string[] {
  const attached = model.assetGroups?.[group] ?? []
  const dependencies = group === 'models' ? modelAssetIds(model.model3d) : group === 'textures' ? modelTextureAssetIds(model.model3d) : []
  return Array.from(new Set([...dependencies, ...attached]))
}

/** Get asset IDs required by a standalone model and its organizer. Playback
 * assets follow the model through workspace switches independently of folders. */
export function projectModelAssetIds(model: ProjectModelScene): string[] {
  return Array.from(new Set([
    ...projectModelGroupAssets(model, 'models'), ...projectModelGroupAssets(model, 'textures'),
    ...projectModelGroupAssets(model, 'images'), ...modelParticlePlaybackAssetIds(model.model3d),
  ]))
}

/** Borrow a standalone model as a temporary owner for the existing draft editor. */
export function projectModelDraftOwner(model: ProjectModelScene): Layer {
  return { ...newModelLayer(model.id, model.model3d.assetId, model.name), model3d: model.model3d }
}

/** Validate optional standalone records when opening portable project JSON.
 * Their IDs share the editor's owner namespace but never address 2D tracks. */
export function assertProjectModelScenes(scene: ChronoScene): void {
  const records = scene.projectModelScenes
  if (records === undefined) return
  if (!Array.isArray(records)) throw new Error('Invalid project 3D scenes.')
  const ids = new Set(scene.layers.map(layer => layer.id))
  const assets = new Map(scene.assets?.map(asset => [asset.id, asset]))
  for (const model of records) {
    if (!model || typeof model.id !== 'string' || !model.id || ids.has(model.id)
      || typeof model.name !== 'string' || !model.name.trim()) throw new Error('Invalid project 3D scene identity.')
    validateModel(model.model3d)
    assertModelTextureImages(model.model3d, scene.assets ?? [])
    if (!model.model3d.assetId || modelAssetIds(model.model3d).some(id => assets.get(id)?.type !== 'model3d'))
      throw new Error('A project 3D scene is missing its model source asset.')
    if (model.assetGroups !== undefined) {
      if (!model.assetGroups || typeof model.assetGroups !== 'object' || Array.isArray(model.assetGroups))
        throw new Error('Invalid 3D scene asset folders.')
      for (const [key, ids] of Object.entries(model.assetGroups)) {
        if (!Object.hasOwn(PROJECT_MODEL_ASSET_GROUPS, key) || !Array.isArray(ids) || new Set(ids).size !== ids.length)
          throw new Error('Invalid 3D scene asset folder.')
        if (ids.some(id => { const asset = assets.get(id); return !asset || !supportsProjectModelAsset(key as ProjectModelAssetGroup, asset) }))
          throw new Error('A 3D scene asset folder contains a missing or incompatible asset.')
      }
    }
    assertModelClipOwnership(scene, projectModelDraftOwner(model))
    ids.add(model.id)
  }
}

/** Return whether deleting an asset would break a standalone 3D scene. */
export function isProjectModelAsset(scene: ChronoScene, assetId: string): boolean {
  return scene.projectModelScenes?.some(model => projectModelAssetIds(model).includes(assetId)) ?? false
}

/** Drop independent authoring records from 2D playback documents. Assets stay
 * available because an asset can also be referenced by a composition layer. */
export function withoutProjectModelScenes(scene: ChronoScene): ChronoScene {
  if (!scene.projectModelScenes) return scene
  const { projectModelScenes: _, ...compositionSource } = scene
  return compositionSource
}
