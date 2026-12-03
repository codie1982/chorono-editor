import type { GameProjectSourceV1 } from '@/lib/game/types'
import { GAME_FOLDERS, gameLibraryFolderLabel, isGameLibraryFolder } from '@/lib/game/libraryFolders'
import type { Asset, ChronoScene } from '@/lib/types'
import type { ProjectFile } from '../desktopProjects'
import { nativeRasterPreviewMime, type NativeRasterPreviewMime } from '../nativeRasterPreview'
import { projectTreeRows, type ProjectTreeRow } from '../projectTreeRows'
import { viewportPreviewPaths } from '../viewportPreviews'

export const GAME_DEFINITION_DRAG_TYPE = 'application/x-chorono-game-definition'

export const GAME_LIBRARY_KIND = {
  folder: 'Folder', level: 'Level', definition: 'Object definition', composition: '2D composition',
  model: '3D scene', asset: 'Asset', file: 'File',
} as const

export const GAME_LIBRARY_ASSET_TYPES: Record<Asset['type'], string> = {
  image: 'Image', video: 'Video', audio: 'Audio', model3d: '3D model', font: 'Font', svg: 'SVG',
  spriteSheet: 'Sprite sheet', gif: 'GIF', lottie: 'Lottie', particlePlayback: 'Particle Playback',
  meshDeformation: 'Mesh Deformation', meshSurfaceMask: 'Mesh Surface Mask',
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
}

export interface GameLibraryCatalog {
  folders: ReadonlyMap<string, GameLibraryFolder>
  contents: ReadonlyMap<string, readonly GameLibraryItem[]>
}

export interface GameLibrarySource {
  source?: GameProjectSourceV1
  scene: Pick<ChronoScene, 'projectModelScenes' | 'assets'>
  tree: ProjectFile[]
  compositions: readonly { id: string; name: string }[]
  previews?: ReadonlyMap<string, string>
}

/** Project the existing 2D/3D asset tree and authored Game records into one
 * browse view. The live project owns the sources and files. Links and previews
 * stay keyed by source ID across renames and placement in a different level. */
export function makeGameLibraryCatalog({ source, scene, tree, compositions, previews }: GameLibrarySource): GameLibraryCatalog {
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
  const addFolder = (id: string, name: string, parent?: string, file?: ProjectFile) => {
    if (folders.has(id)) return
    folders.set(id, { id, name, parent, file })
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
      add({ id: kind + '/' + row.sceneId, name: row.name, kind, folder, sourceId: row.sceneId,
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
  }
  for (const definition of source?.definitions ?? []) {
    const id = 'definition/' + definition.id
    const sourceId = definition.components.find(component => component.type === 'visual2d')?.compositionId
    add({ id, name: definition.name, kind: 'definition', folder: linkedFolder(id, 'game/game-objects'),
      sourceId: definition.id, preview: sourceId ? previews?.get('2d:' + sourceId) : undefined,
      previewPath: sourceId ? saved2D.get(sourceId) : undefined })
  }
  for (const item of Array.from(contents.values()).flat()) {
    if (item.kind !== 'composition' && item.kind !== 'model') continue
    const folder = linkedFolder(item.id, item.folder)
    if (folder !== item.folder) add({ ...item, folder })
  }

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
        if (filter.searchPaths) candidates.push(item.path ?? item.folder, gameLibraryBreadcrumbs(catalog, item.folder).map(node => node.name).join('/'))
        if (filter.searchTypes) candidates.push(gameLibraryItemType(item))
        if (!candidates.some(value => value.toLocaleLowerCase().includes(query))) continue
      }
      if (!results.has(item.id)) results.set(item.id, item)
    }
  }
  return Array.from(results.values())
}
