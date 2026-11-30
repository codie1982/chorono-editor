import type { Asset, ChronoScene } from '@/lib/types'
import { PROJECT_MODEL_ASSET_GROUPS, projectModelGroupAssets, type ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import type { ProjectFile } from './desktopProjects'

export interface ProjectTreeRow {
  key: string
  name: string
  file?: ProjectFile
  children?: ProjectTreeRow[]
  sceneId?: string
  scene2D?: boolean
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

/** Project live scene links over the saved filesystem snapshot. New and
 * renamed scenes appear immediately. A saved path enables Finder and drag
 * actions only when the broker still lists it in this project. */
export function projectTreeRows(scene: Pick<ChronoScene, 'projectModelScenes' | 'assets'>, files: ProjectFile[],
  scenes2D: readonly { id: string; name: string; active: boolean }[] = []): ProjectTreeRow[] {
  const savedScenes = files.find(file => file.path === 'scenes')
  const folders = new Map(savedScenes?.children?.map(folder => [folder.sceneId, folder]))
  const assets = new Map(scene.assets.map(asset => [asset.id, asset]))
  const children = (scene.projectModelScenes ?? []).map((model): ProjectTreeRow => {
    const folder = folders.get(model.id)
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
      children.push(...diskRows(directory?.children ?? [], model.id, group))
      return { key: JSON.stringify([model.id, group]), name, sceneId: model.id, group, file: directory,
        assetFolder: true, children }
    })
    return { key: JSON.stringify([model.id]), name: model.name, sceneId: model.id, file: folder, children: groupRows }
  })
  const flatScenes = scenes2D.map(({ id, name, active }): ProjectTreeRow => ({
    key: JSON.stringify(['2d', id]), name, sceneId: id, scene2D: true, active,
  }))
  return [{ key: '2d-scenes', name: '2D Scenes', children: flatScenes }, { key: 'scenes', name: 'Scenes', file: savedScenes, children }, ...files.filter(file => file.path !== 'scenes').map(fileRow)]
}
