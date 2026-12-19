import type { GameModelLink, GameProjectSourceV1 } from '@/lib/game/types'
import { gameModelKey } from '@/lib/game/model/gameModelLink'
import { gameModelParts } from '@/lib/game/model/gameModelSources'
import { GAME_FOLDERS, gameLibraryFolderLabel, isGameLibraryFolder } from '@/lib/game/libraryFolders'
import { GAME_UI_SCREEN_ROLES } from '@/lib/game/ui-screen'
import type { Asset, ChronoScene } from '@/lib/types'
import type { ProjectFile } from '../desktopProjects'
import { nativeRasterPreviewMime, type NativeRasterPreviewMime } from '../nativeRasterPreview'
import { projectTreeRows, type ProjectTreeRow } from '../projectTreeRows'
import { viewportPreviewPaths } from '../viewportPreviews'
import type { GameCompositionOption } from './gameAuthoring'
import { gameLayerOptions } from '@/lib/game/gameLayerSource'
import { gameVisualLinkKey, type GameVisualLinkUse } from '@/lib/game/gameVisualLinks'
import { GAME_SETUP_FLOW_FOLDER } from '@/lib/game/parameters/setupFlowAuthoring'

export const GAME_DEFINITION_DRAG_TYPE = 'application/x-chorono-game-definition'
export const GAME_PREFAB_DRAG_TYPE = 'application/x-chorono-game-prefab'
export const GAME_BEHAVIOR_DEFAULT_FOLDER = 'game/scripts'
export const GAME_UI_SCREEN_DEFAULT_FOLDER = 'game/ui'
export const GAME_TILE_ATLAS_DEFAULT_FOLDER = 'game/textures'
export const GAME_TILE_MAP_DEFAULT_FOLDER = 'game/levels'
const GAME_ANIMATION_FOLDER = GAME_BEHAVIOR_DEFAULT_FOLDER + '/animation'

export const GAME_LIBRARY_KIND = {
  folder: 'Folder', level: 'Level', definition: 'Object definition', prefab: 'Prefab', composition: '2D composition',
  behavior: 'Behavior Graph', animation: 'Animation Controller', 'ui-screen': 'UI Screen', 'setup-flow': 'Setup Flow',
  'sprite-sheet': 'Sprite Sheet', tileset: 'Tileset', 'tile-map': 'TileMap',
  model: '3D scene', 'model-part': '3D model', 'motion-layer': '2D Motion layer', asset: 'Asset', file: 'File', 'missing-source': 'Missing source',
} as const

export const GAME_LIBRARY_ASSET_TYPES: Record<Asset['type'], string> = {
  image: 'Image', video: 'Video', audio: 'Audio', model3d: '3D model', font: 'Font', svg: 'SVG',
  spriteSheet: 'Sprite sheet', gif: 'GIF', lottie: 'Lottie', particlePlayback: 'Particle Playback',
  fluidPlayback: 'Fluid Playback', gasPlayback: 'Gas Playback',
  meshDeformation: 'Mesh Deformation', meshSurfaceMask: 'Mesh Surface Mask', modelRenderSequence: '3D render sequence',
}
export type GameLibraryKind = keyof typeof GAME_LIBRARY_KIND
export type GameLibraryFilterType = GameLibraryKind | `media/${Asset['type']}` | 'all'

/** A library card links a stable source identifier and borrows any preview.
 * `folder` is the catalog location. `path` exists only for a real project item. */
export interface GameLibraryItem {
  id: string
  name: string
  kind: GameLibraryKind
  folder: string
  sourceId?: string
  compositionId?: string
  sourceLabel?: string
  tileMapLevelId?: string
  model?: GameModelLink
  missingSource?: GameVisualLinkUse
  path?: string
  file?: ProjectFile
  asset?: Asset
  preview?: string
  previewPath?: string
  previewMime?: NativeRasterPreviewMime
}

export interface GameLibraryFolder {
  id: string
  name: string
  parent?: string
  file?: ProjectFile
  sourceOnly?: boolean
}

export interface GameLibraryCatalog {
  folders: ReadonlyMap<string, GameLibraryFolder>
  contents: ReadonlyMap<string, readonly GameLibraryItem[]>
}

export interface GameLibrarySource {
  source?: GameProjectSourceV1
  scene: Pick<ChronoScene, 'projectModelScenes' | 'assets'>
  tree: ProjectFile[]
  compositions: readonly GameCompositionOption[]
  previews?: ReadonlyMap<string, string>
  animationSources?: ReadonlyMap<string, Pick<ChronoScene, 'composition' | 'stateMachines'>>
  missingSources?: readonly GameVisualLinkUse[]
}

/** State Machine IDs are scoped to their 2D source. Keep the tuple unambiguous
 * for selection, favorites and focus even when names or IDs repeat. */
export function gameAnimationLibraryItemId(compositionId: string, machineId: string): string {
  return 'animation/' + JSON.stringify([compositionId, machineId])
}

/** Project the existing 2D/3D asset tree and authored Game records into one
 * browse view. The live project owns the sources and files. Links and previews
 * stay keyed by source ID across renames and placement in a different level. */
export function makeGameLibraryCatalog({ source, scene, tree, compositions, previews, animationSources, missingSources }: GameLibrarySource): GameLibraryCatalog {
  const folders = new Map<string, GameLibraryFolder>()
  const contents = new Map<string, GameLibraryItem[]>()
  const saved2D = viewportPreviewPaths(tree, '2d')
  const saved3D = viewportPreviewPaths(tree, '3d')

  /** Store one listing per stable source within each folder. */
  const add = (item: GameLibraryItem) => {
    const items = contents.get(item.folder) ?? []
    if (!items.some(existing => existing.id === item.id)) items.push(item)
    contents.set(item.folder, items)
  }

  /** Register a searchable folder and its navigation card. */
  const addFolder = (id: string, name: string, parent?: string, file?: ProjectFile, sourceOnly = false) => {
    if (folders.has(id)) return
    folders.set(id, { id, name, parent, file, ...(sourceOnly ? { sourceOnly: true } : {}) })
    if (parent) add({ id: 'folder/' + id, name, kind: 'folder', folder: parent, sourceId: id, path: file?.path })
  }

  /** Link stored files through broker-owned paths. */
  const addFile = (folder: string, file: ProjectFile) => {
    const previewMime = file.assetLocation === 'entry' ? nativeRasterPreviewMime(file.name) : undefined
    add({ id: 'file/' + file.path, name: file.name, kind: 'file', folder, path: file.path, file,
      previewMime, previewPath: previewMime ? file.path : undefined })
  }

  /** Traverse shared Project rows and collapse generated mirror files into their
   * owning composition or model card. Reusable media keeps the original asset. */
  const sharedRow = (row: ProjectTreeRow, folder: string) => {
    if (row.sceneFile) return
    if (row.sceneId && !row.group) {
      const kind = row.scene2D ? 'composition' : 'model'
      const emitters = row.scene2D ? compositions.find(source => source.id === row.sceneId)?.emitters?.length : undefined
      add({ id: kind + '/' + row.sceneId, name: row.name, kind, folder, sourceId: row.sceneId,
        ...(kind === 'model' && { model: { sceneId: row.sceneId } }),
        ...(emitters && { sourceLabel: emitters === 1 ? 'Particle Emitter' : `${emitters} Particle Emitters` }),
        path: row.sceneSource?.path, preview: previews?.get((row.scene2D ? '2d:' : '3d:') + row.sceneId),
        previewPath: (row.scene2D ? saved2D : saved3D).get(row.sceneId) })
    } else if (row.asset) {
      const asset = row.asset
      const image = ['image', 'svg', 'gif', 'spriteSheet'].includes(asset.type)
      add({ id: 'asset/' + asset.id, name: row.name, kind: 'asset', folder, sourceId: asset.id,
        path: row.file?.path, file: row.file, asset, preview: image ? asset.url : undefined })
    } else if (row.children) {
      const id = row.file?.path ?? folder + '/' + row.key
      addFolder(id, row.name, folder, row.file)
      for (const child of row.children) sharedRow(child, id)
    } else if (row.file) addFile(folder, row.file)
  }

  const nativeGame = tree.find(file => file.path === 'game')
  addFolder('game', 'Game', undefined, nativeGame)
  if (missingSources?.length) {
    addFolder('missing-sources', 'Missing Sources', 'game', undefined, true)
    for (const source of missingSources) add({
      id: 'missing/' + gameVisualLinkKey(source.link), kind: 'missing-source', folder: 'missing-sources',
      name: source.name, sourceLabel: source.link.kind === 'sprite' ? 'Texture'
        : source.link.kind === 'model' ? '3D model' : '2D Motion',
      missingSource: source,
    })
  }
  /** Read Game folders from the host tree and fill missing standard nodes in
   * portable documents, before adding source-owned asset cards. */
  const gameRow = (file: ProjectFile, parent: string) => {
    if (!file.children) { addFile(parent, file); return }
    const name = parent === 'game' ? gameLibraryFolderLabel(file.name) : file.name
    addFolder(file.path, name, parent, file)
    for (const child of file.children) gameRow(child, file.path)
  }
  const gameFiles = nativeGame?.children ?? []
  for (const [segment, label] of Object.entries(GAME_FOLDERS)) {
    const folder = gameFiles.find(file => file.name === segment && file.children)
    if (folder) gameRow(folder, 'game')
    else addFolder('game/' + segment, label, 'game')
  }
  for (const file of gameFiles) if (!file.children || !Object.hasOwn(GAME_FOLDERS, file.name)) gameRow(file, 'game')

  const assets = projectTreeRows(scene, tree, compositions.map(item => ({ ...item, active: false }))).find(row => row.key === 'assets')
  addFolder('assets', 'Assets', undefined, assets?.file)
  for (const child of assets?.children ?? []) sharedRow(child, 'assets')

  addFolder('3d-modeling', '3D Modeling', undefined, undefined, true)
  for (const owner of scene.projectModelScenes ?? []) {
    const folder = `3d-modeling/${owner.id}`
    addFolder(folder, owner.name, '3d-modeling', undefined, true)
    const preview = previews?.get('3d:' + owner.id)
    const previewPath = saved3D.get(owner.id)
    add({ id: 'model/' + owner.id, kind: 'model', folder, name: owner.name, sourceId: owner.id,
      model: { sceneId: owner.id }, preview, previewPath })
    for (const { link, name } of gameModelParts(owner, scene.assets)) {
      add({ id: 'model-part/' + gameModelKey(link), kind: 'model-part', folder, name, sourceId: link.part.id,
        model: link, sourceLabel: owner.name })
    }
  }

  addFolder('2d-motion', '2D Motion', undefined, undefined, true)
  for (const composition of compositions) {
    if (!composition.source) continue
    const folder = `2d-motion/${composition.id}`
    addFolder(folder, composition.name, '2d-motion', undefined, true)
    for (const layer of gameLayerOptions(composition.source)) {
      add({ id: `motion-layer/${composition.id}/${layer.id}`, kind: 'motion-layer', folder, name: layer.name,
        compositionId: composition.id, sourceId: layer.id, sourceLabel: layer.type === 'group' ? 'Group' : composition.name })
    }
  }

  /** Resolve the authored folder link independently from the source ID. Missing
   * saved folders stay browsable as virtual folders in a portable project. */
  const linkedFolder = (id: string, fallback: string) => {
    const path = source?.libraryFolders?.[id]
    if (!isGameLibraryFolder(path)) return fallback
    let parent = 'game'
    for (const segment of path.split('/').slice(1)) {
      const id = parent + '/' + segment
      const label = parent === 'game' ? gameLibraryFolderLabel(segment) : segment
      addFolder(id, label, parent)
      parent = id
    }
    return parent
  }
  for (const level of source?.levels ?? []) {
    const id = 'level/' + level.id
    add({ id, name: level.name, kind: 'level', folder: linkedFolder(id, 'game/levels'), sourceId: level.id })
    for (const map of level.tileMaps ?? []) {
      const id = `tile-map/${map.id}`
      add({ id, name: map.name, kind: 'tile-map', folder: linkedFolder(id, GAME_TILE_MAP_DEFAULT_FOLDER), sourceId: map.id,
        tileMapLevelId: level.id, sourceLabel: `${level.name} · ${map.columns} × ${map.rows} cells` })
    }
  }
  if (source?.tileAtlases?.length) addFolder(GAME_TILE_ATLAS_DEFAULT_FOLDER, 'Textures', 'game')
  for (const atlas of source?.tileAtlases ?? []) {
    const id = `tile-atlas/${atlas.id}`
    const unit = atlas.kind === 'tileset' ? 'tile' : 'frame'
    add({ id, name: atlas.name, kind: atlas.kind, folder: linkedFolder(id, GAME_TILE_ATLAS_DEFAULT_FOLDER), sourceId: atlas.id,
      preview: atlas.asset.url, sourceLabel: `${atlas.columns} × ${atlas.rows} · ${atlas.frameCount} ${unit}${atlas.frameCount === 1 ? '' : 's'}` })
  }
  for (const definition of source?.definitions ?? []) {
    const id = 'definition/' + definition.id
    const visual = definition.components.find(component => component.type === 'visual2d')
    const sourceId = visual?.compositionId
    add({ id, name: definition.name, kind: 'definition', folder: linkedFolder(id, 'game/game-objects'),
      sourceId: definition.id, ...(visual?.sourceLayerId && { sourceLabel: 'Linked 2D Motion layer' }),
      preview: sourceId && !visual?.sourceLayerId ? previews?.get('2d:' + sourceId) : undefined,
      previewPath: sourceId && !visual?.sourceLayerId ? saved2D.get(sourceId) : undefined })
  }
  for (const prefab of source?.prefabs ?? []) {
    const id = 'prefab/' + prefab.id
    const count = prefab.members.length
    add({ id, name: prefab.name, kind: 'prefab', folder: linkedFolder(id, 'game/prefabs'), sourceId: prefab.id,
      sourceLabel: count === 1 ? '1 Actor' : `${count} Actors` })
  }
  for (const graph of source?.behaviorGraphs ?? []) {
    const id = 'behavior/' + graph.id
    add({ id, name: graph.name, kind: 'behavior', folder: linkedFolder(id, GAME_BEHAVIOR_DEFAULT_FOLDER), sourceId: graph.id,
      ...(graph.code && { sourceLabel: 'Code Component · TypeScript' }) })
  }
  for (const flow of source?.setupFlows ?? []) {
    const id = 'setup-flow/' + flow.id
    add({ id, name: flow.name, kind: 'setup-flow', folder: linkedFolder(id, GAME_SETUP_FLOW_FOLDER), sourceId: flow.id })
  }
  for (const screen of source?.uiScreens ?? []) {
    const id = 'ui-screen/' + screen.id
    add({ id, name: screen.name, kind: 'ui-screen', folder: linkedFolder(id, GAME_UI_SCREEN_DEFAULT_FOLDER),
      sourceId: screen.id, sourceLabel: GAME_UI_SCREEN_ROLES[screen.role] })
  }
  for (const item of Array.from(contents.values()).flat()) {
    if (item.kind !== 'composition' && item.kind !== 'model') continue
    const folder = linkedFolder(item.id, item.folder)
    if (folder !== item.folder) add({ ...item, folder })
  }
  animationSources?.forEach(({ composition, stateMachines }, compositionId) => {
    for (const machine of stateMachines ?? []) {
      addFolder(GAME_ANIMATION_FOLDER, 'Animation', GAME_BEHAVIOR_DEFAULT_FOLDER, undefined, true)
      add({ id: gameAnimationLibraryItemId(compositionId, machine.id), name: machine.name, kind: 'animation',
        folder: GAME_ANIMATION_FOLDER, sourceId: machine.id, compositionId, sourceLabel: composition.id })
    }
  })

  return { folders, contents }
}

/** Show a concise media role in list/column views and match it during search. */
export function gameLibraryItemType(item: GameLibraryItem): string {
  const type = getLibraryAssetType(item)
  return type ? GAME_LIBRARY_ASSET_TYPES[type] : GAME_LIBRARY_KIND[item.kind]
}

/** Raster files stay native Project entries and appear in their media filter. */
function getLibraryAssetType(item: GameLibraryItem): Asset['type'] | undefined {
  return item.asset?.type ?? (item.previewMime ? item.previewMime === 'image/gif' ? 'gif' : 'image' : undefined)
}

/** Build navigable breadcrumbs from parent links rather than parsing a source path. */
export function gameLibraryBreadcrumbs(catalog: GameLibraryCatalog, folder: string): GameLibraryFolder[] {
  const path: GameLibraryFolder[] = []
  for (let node = catalog.folders.get(folder); node; node = node.parent ? catalog.folders.get(node.parent) : undefined) {
    path.unshift(node)
  }
  return path
}

export interface GameLibraryFilter {
  query: string
  type: GameLibraryFilterType
  recursive: boolean
  showFolders: boolean
  showEmpty: boolean
  searchPaths: boolean
  searchTypes: boolean
}

/** Search within the selected folder. Descendants are included only when
 * recursive filtering is active. Repeated library links retain one result. */
export function filterGameLibrary(catalog: GameLibraryCatalog, folder: string, filter: GameLibraryFilter): GameLibraryItem[] {
  const query = filter.query.trim().toLocaleLowerCase()
  const recurse = filter.recursive && (!!query || filter.type !== 'all')
  const results = new Map<string, GameLibraryItem>()
  const pending = [folder]
  for (const id of pending) {
    for (const item of catalog.contents.get(id) ?? []) {
      if (recurse && item.kind === 'folder' && item.sourceId) pending.push(item.sourceId)
      if (item.kind === 'folder' && (!filter.showFolders || (!filter.showEmpty && !catalog.contents.get(item.sourceId ?? '')?.length))) continue
      if (filter.type !== 'all' && item.kind !== filter.type && `media/${getLibraryAssetType(item)}` !== filter.type) continue
      if (query) {
        const candidates = [item.name]
        if (item.sourceLabel) candidates.push(item.sourceLabel)
        if (filter.searchPaths) candidates.push(item.path ?? item.folder, gameLibraryBreadcrumbs(catalog, item.folder).map(node => node.name).join('/'))
        if (filter.searchTypes) candidates.push(gameLibraryItemType(item))
        if (!candidates.some(value => value.toLocaleLowerCase().includes(query))) continue
      }
      if (!results.has(item.id)) results.set(item.id, item)
    }
  }
  return Array.from(results.values())
}
