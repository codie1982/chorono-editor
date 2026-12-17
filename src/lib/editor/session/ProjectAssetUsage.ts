import { AssetIndex } from '../../asset/AssetIndex'
import { gameImageAssetIds } from '../../game/sprite/gameSpriteSource'
import { projectModelAssetIds } from '../../model3d/source/projectModelScenes'
import { modelAssetIds } from '../../model3d/content/modelContent'
import type { HistoryState } from '../history'
import { INITIAL_2D_SCENE_ID, withProjectReimportedAssets } from './Project2DWorkspace'

export interface AssetConsumer {
  kind: 'layer' | 'background' | '3d' | 'image' | 'recipe' | 'game'
  id: string
  name: string
  sceneId?: string
  sceneName?: string
  inactive?: boolean
  modelBinding?: boolean
}

/** Layer and image IDs can occur on several canvases. Keep each owner scoped
 * without assuming a reserved separator in imported identifiers. */
export function consumerKey(owner: AssetConsumer) {
  return JSON.stringify([owner.kind, owner.sceneId, owner.id])
}

/** Build both directions in one pass per committed canvas. Standalone models
 * belong to the active project library. Ignore history, folder membership and
 * unused library copies. No URLs or media resources leave this index. */
export function projectAssetIndex(history: HistoryState) {
  const active = history.present
  const consumers = new Map<string, AssetConsumer[]>()
  const sources = new Map<string, string[]>()
  const names = new Map(active.assets.map(a => [a.id, a.name]))
  const add = (assetId: string, owner: AssetConsumer) => {
    const owners = consumers.get(assetId) ?? []
    owners.push(owner)
    consumers.set(assetId, owners)
    const key = consumerKey(owner)
    const ids = sources.get(key) ?? []
    ids.push(assetId)
    sources.set(key, ids)
  }
  const index = new AssetIndex()
  for (const entry of history.workspace2D?.scenes ?? [{ id: INITIAL_2D_SCENE_ID }]) {
    const scene = entry.history ? withProjectReimportedAssets(entry.history.present, active.assets) : active
    const scope = { sceneId: entry.id, sceneName: scene.composition.id, inactive: !!entry.history }
    const layers = new Map(scene.layers.map(layer => [layer.id, layer]))
    const assets = new Map(scene.assets.map(asset => [asset.id, asset.name]))
    assets.forEach((name, id) => { if (!names.has(id)) names.set(id, name) })
    index.build(scene.layers, scene.composition, scene.assets)
    index.referencedIds().forEach(assetId => {
      for (const id of index.getLayerIds(assetId)) {
        const layer = layers.get(id)!
        add(assetId, { ...scope, kind: 'layer', id, name: layer.name,
          modelBinding: !!layer.model3d?.content && modelAssetIds(layer.model3d).includes(assetId) })
      }
      if (index.hasCompositionReference(assetId))
        add(assetId, { ...scope, kind: 'background', id: entry.id, name: 'Background' })
      for (const id of index.getSourceDocumentOwners(assetId))
        add(assetId, { ...scope, kind: 'image', id, name: assets.get(id) ?? id })
    })
    scene.physics?.rigidBakes.forEach(({ recipe }, position) => {
      const paint = recipe.fractureAppearance
      if (paint?.kind === 'image') add(paint.assetId, { ...scope, kind: 'recipe', id: String(position), name: 'Fracture appearance' })
    })
  }
  for (const model of active.projectModelScenes ?? []) {
    for (const id of projectModelAssetIds(model)) add(id, { kind: '3d', id: model.id, name: model.name })
  }
  gameImageAssetIds(history.gameWorkspace?.present).forEach(id => add(id, { kind: 'game', id, name: 'Sprite or atlas' }))
  return { consumers, sources, names }
}

/** Keep the reimport report backward compatible. An inactive model binding
 * prevents replacing geometry even if the active canvas has no boxes. */
export function projectAssetUsage(history: HistoryState, assetId: string) {
  const owners = projectAssetIndex(history).consumers.get(assetId) ?? []
  const scenes = new Map<string, { id: string; layerIds: string[]; background: boolean }>()
  const models3D: string[] = []
  const imageDocuments = new Set<string>()
  const inactiveBindings = new Set<string>()
  for (const owner of owners) {
    if (owner.kind === '3d') models3D.push(owner.id)
    if (owner.kind === 'image') imageDocuments.add(owner.id)
    if (owner.kind !== 'layer' && owner.kind !== 'background') continue
    const id = owner.sceneId!
    const row = scenes.get(id) ?? { id, layerIds: [], background: false }
    if (owner.kind === 'background') row.background = true
    else row.layerIds.push(owner.id)
    if (owner.inactive && owner.modelBinding) inactiveBindings.add(id)
    scenes.set(id, row)
  }
  return { scenes2D: Array.from(scenes.values()), models3D, imageDocuments: Array.from(imageDocuments),
    inactiveBindings: Array.from(inactiveBindings), referenced: owners.length > 0 }
}
