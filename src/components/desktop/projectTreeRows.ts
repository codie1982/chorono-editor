import type { Asset, ChronoScene } from '@/lib/types'
import { PROJECT_MODEL_ASSET_GROUPS, projectModelGroupAssets, type ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import type { ProjectFile } from './desktopProjects'

export type ProjectTreeIcon = 'assets' | 'viewport' | 'box' | 'folder' | 'image' | 'film' | 'audio' | 'font' | 'file' | 'history' | 'export'

const folderIcons: Readonly<Record<string, ProjectTreeIcon>> = {
  assets: 'assets', images: 'image', textures: 'image', videos: 'film', audio: 'audio', fonts: 'font', models: 'box',
  versions: 'history', output: 'export', '2d-scenes': 'viewport', '3d-scenes': 'box',
}

/** Pair familiar file silhouettes with their kind, independent of row depth. */
export function projectTreeIcon(row: ProjectTreeRow): ProjectTreeIcon {
  if (row.sceneFile) return 'file'
  if (row.sceneId && !row.group) return row.scene2D ? 'viewport' : 'box'
  if (row.children) return folderIcons[row.key] ?? folderIcons[row.group ?? row.name] ?? 'folder'
  if (/\.(?:png|webp|jpe?g|gif|avif|svg)$/i.test(row.name)) return 'image'
  if (/\.(?:mp4|webm|mov)$/i.test(row.name)) return 'film'
  if (/\.(?:wav|mp3|ogg|m4a)$/i.test(row.name)) return 'audio'
  if (/\.(?:glb|gltf|obj)$/i.test(row.name)) return 'box'
  if (/\.(?:ttf|otf|woff2?)$/i.test(row.name)) return 'font'
  return 'file'
}

/** Keep matching entries and their ancestors while leaving the saved
 * disclosure state intact. A matched folder retains its immediate hierarchy. */
export function filterProjectTree(nodes: ProjectTreeRow[], query: string): ProjectTreeRow[] {
  if (!query) return nodes
  return nodes.flatMap(node => {
    if (node.name.toLocaleLowerCase().includes(query)) return [node]
    const children = node.children && filterProjectTree(node.children, query)
    return children?.length ? [{ ...node, children }] : []
  })
}

export interface ProjectTreeRow {
  key: string
  name: string
  file?: ProjectFile
  children?: ProjectTreeRow[]
  sceneId?: string
  scene2D?: boolean
  sceneSource?: ProjectFile
  /** Both the folder and its source file open the same live editor document. */
  sceneFile?: boolean
  active?: boolean
  group?: ProjectModelAssetGroup
  asset?: Asset
  linked?: boolean
  assetFolder?: boolean
}

/** Convert broker-owned paths without using labels as identifiers. */
function fileRow(file: ProjectFile): ProjectTreeRow {
  return { key: file.path, name: file.name, file, children: file.children?.map(fileRow) }
}

/** Show user-created nested folders while suppressing old generated mirrors. */
function diskRows(files: ProjectFile[], sceneId: string, group: ProjectModelAssetGroup): ProjectTreeRow[] {
  return files.flatMap<ProjectTreeRow>(file => {
    if (file.children) return [{ ...fileRow(file), children: diskRows(file.children, sceneId, group) }]
    return /-[a-f0-9]{16}\.[a-z0-9]{1,8}$/i.test(file.name) ? [] : [{ ...fileRow(file), sceneId, group }]
  })
}

/** Show the saved scene file with a stable activation target. The asset broker
 * supplies the actual file path; the revision in the open project stays live. */
function sceneFileRow(folder: ProjectFile | undefined, id: string, scene2D = false): ProjectTreeRow[] {
  const file = folder?.sceneSource
  return file ? [{ ...fileRow(file), sceneId: id, scene2D, sceneFile: true }] : []
}

/** Project live scene links over the saved filesystem snapshot. New and
 * renamed scenes appear immediately. A saved path enables Finder and drag
 * actions only when the broker still lists it in this project. */
export function projectTreeRows(scene: Pick<ChronoScene, 'projectModelScenes' | 'assets'>, files: ProjectFile[],
  scenes2D: readonly { id: string; name: string; active: boolean }[] = []): ProjectTreeRow[] {
  const library = files.find(file => file.path === 'assets')
  const sceneLibrary = library?.children?.find(file => file.path === 'assets/scenes')
  const twoD = sceneLibrary?.children?.find(file => file.name === '2d')
  const threeD = sceneLibrary?.children?.find(file => file.name === '3d')
  const legacy = files.find(file => file.path === 'scenes')
  const folders2D = new Map(twoD?.children?.map(folder => [folder.sceneId, folder]))
  const folders3D = new Map(threeD?.children?.map(folder => [folder.sceneId, folder]))
  const legacyFolders = new Map(legacy?.children?.map(folder => [folder.sceneId, folder]))
  const assets = new Map(scene.assets.map(asset => [asset.id, asset]))
  const children = (scene.projectModelScenes ?? []).map((model): ProjectTreeRow => {
    const legacyFolder = legacyFolders.get(model.id)
    const folder = folders3D.get(model.id) ?? legacyFolder
    const groupRows = Object.entries(PROJECT_MODEL_ASSET_GROUPS).map(([groupKey, name]): ProjectTreeRow => {
      const group = groupKey as ProjectModelAssetGroup
      const directory = folder?.children?.find(file => file.name === group)
      const filesByName = new Map(directory?.children?.map(file => [file.name, file]))
      const savedLinks = new Map(folder?.sceneFiles?.filter(link => link.group === group).map(link => [link.id, link.file]))
      const children: ProjectTreeRow[] = []
      for (const id of projectModelGroupAssets(model, group)) {
        const asset = assets.get(id)
        if (!asset) continue
        const filename = savedLinks.get(id)
        children.push({ key: JSON.stringify([model.id, group, id]), sceneId: model.id, group, asset, name: asset.name,
          linked: model.assetGroups?.[group]?.includes(id), file: filename ? filesByName.get(filename) : undefined })
      }
      const legacyFiles = folder !== legacyFolder ? legacyFolder?.children?.find(file => file.name === group)?.children : undefined
      children.push(...diskRows([...(directory?.children ?? []), ...(legacyFiles ?? [])], model.id, group))
      return { key: JSON.stringify([model.id, group]), name, sceneId: model.id, group, file: directory,
        assetFolder: true, children }
    })
    return { key: JSON.stringify([model.id]), name: model.name, sceneId: model.id,
      file: folder, sceneSource: folder?.sceneSource, children: [...sceneFileRow(folder, model.id), ...groupRows] }
  })
  const flatScenes = scenes2D.map(({ id, name, active }): ProjectTreeRow => {
    const folder = folders2D.get(id)
    const source = sceneFileRow(folder, id, true)
    return { key: JSON.stringify(['2d', id]), name, sceneId: id, scene2D: true, active,
      file: folder, sceneSource: folder?.sceneSource, ...(source.length ? { children: source } : {}) }
  })
  const assetTree: ProjectTreeRow = { key: 'assets', name: 'Assets', file: library, children: [
    { key: '2d-scenes', name: '2D Scenes', file: twoD, children: flatScenes },
    { key: '3d-scenes', name: '3D Scenes', file: threeD, children },
    ...(library?.children ?? []).filter(file => file !== sceneLibrary).map(fileRow),
  ] }
  return [assetTree, ...files.filter(file => file !== library && file !== legacy).map(fileRow)]
}
