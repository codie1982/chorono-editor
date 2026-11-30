const { createHash } = require('node:crypto')
const { lstat, opendir } = require('node:fs/promises')
const { ensureProjectDirectory, mirrorAsset, mirrorLibraryAsset, projectPath, readBounded, writeAtomic, SCENE_LIMIT } = require('./files.cjs')

const GROUPS = ['models', 'textures', 'images']
const SCENES = 'assets/scenes'
const SOURCE = 'scene.chorono.json'
const INDEX = 'index.chorono.json'
const PREVIEW = 'preview.webp'
const PREVIEW_LIMIT = 96 * 1024
const INDEX_LIMIT = 1024 * 1024
const SCENE_LIMITS = { '2d': 64, '3d': 1000 }

/** Stable directories use the identity instead of the visible name. */
function folderName(id) {
  return createHash('sha256').update(id).digest('hex').slice(0, 24)
}

/** Split the portable workspace into present 2D scenes. The active source is
 * the root. Inactive embedded media references resolve through its shared table
 * before any per-scene file is published. Previous history stays in the archive. */
function project2DScenes(project) {
  const session = project.editorSession
  const workspace = session?.version === 2 ? session.workspace2D : { activeId: 'main', scenes: [{ id: 'main' }] }
  if (!Array.isArray(workspace?.scenes) || workspace.scenes.length > SCENE_LIMITS['2d']) throw new Error('Invalid project 2D scene list.')
  const media = new Map((session?.media ?? []).map(entry =>
    [entry.key, entry.presentAssetIndex === undefined ? entry.dataUrl : project.assets[entry.presentAssetIndex]?.url]))
  const ids = new Set()
  const scenes = workspace.scenes.map(entry => {
    const { id, playhead } = entry
    const scene = id === workspace.activeId ? project : entry.present
    if (typeof id !== 'string' || !id || ids.has(id) || typeof scene?.composition?.id !== 'string' || !Array.isArray(scene.assets)) {
      throw new Error('Invalid saved 2D scene.')
    }
    ids.add(id)
    const { editorSession: _, projectModelScenes: __, ...source } = scene
    const assets = scene.assets.map(asset => {
      const url = media.get(asset?.url) ?? asset?.url
      if (typeof url === 'string' && url.startsWith('chorono-session-media:')) throw new Error('Missing project 2D scene media.')
      return { ...asset, url }
    })
    return { id, name: source.composition.id, playhead, source: { ...source, assets } }
  })
  if (!ids.has(workspace.activeId)) throw new Error('Missing active 2D scene.')
  return scenes
}

/** Publish the bounded scene payload before its small tree index. Both paths
 * are derived from known parent directories and stable scene identity. */
async function writeScene(root, directory, metadata, source) {
  const json = JSON.stringify({ ...metadata, ...source }, null, 2)
  const index = JSON.stringify(metadata, null, 2)
  if (Buffer.byteLength(json) > SCENE_LIMIT || Buffer.byteLength(index) > INDEX_LIMIT) throw new Error('A project scene file exceeds its size limit.')
  await writeAtomic(projectPath(root, directory + '/' + SOURCE, true), json)
  await writeAtomic(projectPath(root, directory + '/' + INDEX, true), index)
}

/** Only known scene IDs can publish a bounded WebP beside their source.
 * Invalid or unavailable thumbnails do not obstruct the workspace save. */
async function writePreview(root, directory, value) {
  if (typeof value !== 'string' || value.length > PREVIEW_LIMIT * 4 / 3 + 24) return
  const match = /^data:image\/webp;base64,([a-z0-9+/=]+)$/i.exec(value)
  if (!match) return
  const data = Buffer.from(match[1], 'base64')
  if (data.length < 16 || data.length > PREVIEW_LIMIT || data.toString('ascii', 0, 4) !== 'RIFF' ||
      data.toString('ascii', 8, 12) !== 'WEBP' || data.readUInt32LE(4) !== data.length - 8) return
  await writeAtomic(projectPath(root, directory + '/' + PREVIEW, true), data)
}

/** Materialize each saved scene under assets/scenes. 2D sources refer to
 * shared media paths; 3D retains organizer groups and their editable source.
 * Files are saved views of the portable workspace, which remains the owner
 * of shared assets, Undo/Redo and scene switching. Legacy folders are kept. */
async function mirrorProjectScenes(root, project, previews) {
  const scenes2D = project2DScenes(project), models = project.projectModelScenes ?? []
  if (!Array.isArray(models) || models.length > SCENE_LIMITS['3d']) throw new Error('A folder project supports up to 1000 3D scenes.')
  const assets = new Map(project.assets.filter(asset => typeof asset?.id === 'string').map(asset => [asset.id, asset]))
  const mirrored = new Map()
  const sharedPath = async asset => {
    let byUrl = mirrored.get(asset?.id)
    if (!byUrl) { byUrl = new Map(); mirrored.set(asset?.id, byUrl) }
    if (!byUrl.has(asset?.url)) byUrl.set(asset?.url, await mirrorLibraryAsset(root, asset))
    return byUrl.get(asset?.url)
  }
  await ensureProjectDirectory(root, 'assets/textures')
  await ensureProjectDirectory(root, SCENES)
  await ensureProjectDirectory(root, SCENES + '/2d')
  await ensureProjectDirectory(root, SCENES + '/3d')
  // Keep the active scene's library filename for a shared ID/source revision.
  for (const asset of project.assets) await sharedPath(asset)
  for (const { id, name, source, playhead } of scenes2D) {
    const directory = SCENES + '/2d/' + folderName(id)
    await ensureProjectDirectory(root, directory)
    const localAssets = []
    for (const asset of source.assets) {
      const file = await sharedPath(asset)
      localAssets.push(file ? { ...asset, url: file, storage: { ...asset.storage, mode: 'projectPackage' } } : asset)
    }
    await writeScene(root, directory, { version: 1, kind: '2d', id, name }, { playhead, source: { ...source, assets: localAssets } })
    await writePreview(root, directory, previews?.['2d']?.[id])
  }
  for (const scene of models) {
    if (typeof scene?.id !== 'string' || !scene.id || typeof scene.name !== 'string') throw new Error('Invalid project scene identity.')
    const directory = SCENES + '/3d/' + folderName(scene.id)
    await ensureProjectDirectory(root, directory)
    const files = []
    const model = scene.model3d
    const modelIds = [model?.assetId, ...Object.values(model?.content?.instances ?? {}).map(instance => instance?.assetId)]
    for (const group of GROUPS) {
      const subfolder = directory + '/' + group
      await ensureProjectDirectory(root, subfolder)
      const links = scene.assetGroups?.[group] ?? []
      if (!Array.isArray(links)) throw new Error('Invalid 3D scene asset links.')
      for (const id of new Set(group === 'models' ? modelIds.concat(links) : links)) {
        const asset = assets.get(id)
        const file = await mirrorAsset(root, subfolder, asset)
        if (!file) continue
        files.push({ id, group, file })
        if (group === 'textures') await mirrorAsset(root, 'assets/textures', asset)
      }
    }
    await writeScene(root, directory, { version: 1, kind: '3d', id: scene.id, name: scene.name, files },
      { model3d: model, assetGroups: scene.assetGroups })
    await writePreview(root, directory, previews?.['3d']?.[scene.id])
  }
}

/** Recover managed folders independently of the generic file tree's node
 * budget. The broker validates a small index, directory hash and source file
 * before exposing an openable row. Optional media children use the listed tree. */
async function identifySceneGroup(root, tree, path, kind, legacy = false) {
  const existing = new Map(tree?.children?.map(folder => [folder.name, folder]))
  const result = []
  try {
    const directory = await opendir(projectPath(root, path))
    for await (const item of directory) {
      if (!item.isDirectory() || !/^[a-f0-9]{24}$/.test(item.name)) continue
      const folderPath = path + '/' + item.name
      const sourcePath = folderPath + '/' + SOURCE
      try {
        const descriptor = JSON.parse((await readBounded(projectPath(root, legacy ? sourcePath : folderPath + '/' + INDEX), INDEX_LIMIT)).toString('utf8'))
        if (descriptor.version !== 1 || (!legacy && descriptor.kind !== kind) || typeof descriptor.id !== 'string'
          || folderName(descriptor.id) !== item.name || (kind === '3d' && !Array.isArray(descriptor.files))) continue
        if (!(await lstat(projectPath(root, sourcePath))).isFile()) continue
        const folder = existing.get(item.name) ?? { name: item.name, path: folderPath, children: [] }
        const previewPath = folderPath + '/' + PREVIEW
        const preview = !legacy && await lstat(projectPath(root, folderPath) + '/' + PREVIEW).catch(() => null)
        result.push({ ...folder, scenePreview: preview && preview.isFile() && preview.size <= PREVIEW_LIMIT ? previewPath : undefined, sceneId: descriptor.id, sceneSource: { name: SOURCE, path: sourcePath },
          sceneFiles: descriptor.files?.filter(link => typeof link?.id === 'string' && GROUPS.includes(link.group)
            && typeof link.file === 'string' && !!link.file && !link.file.startsWith('.') && !/[/\\\0]/u.test(link.file)) })
        if (result.length >= SCENE_LIMITS[kind]) break
      } catch { /* Stale or invalid indexes stay out of the scene list. */ }
    }
  } catch { /* Legacy workspaces may have no saved scene directory yet. */ }
  return result.length || tree ? { name: path.split('/').at(-1), path, children: result } : null
}

/** Annotate both current scene categories and legacy 3D folders without
 * reading the scene payloads. Live labels and edits stay in the renderer. */
async function identifySceneFolders(root, tree) {
  let assets = tree.find(node => node.path === 'assets')
  const scenes = assets?.children?.find(node => node.path === SCENES)
  const legacy = tree.find(node => node.path === 'scenes')
  const [twoD, threeD, old] = await Promise.all([
    identifySceneGroup(root, scenes?.children?.find(node => node.name === '2d'), SCENES + '/2d', '2d'),
    identifySceneGroup(root, scenes?.children?.find(node => node.name === '3d'), SCENES + '/3d', '3d'),
    identifySceneGroup(root, legacy, 'scenes', '3d', true),
  ])
  if (twoD || threeD) {
    if (!assets) { assets = { name: 'assets', path: 'assets', children: [] }; tree.push(assets) }
    assets.children = [
      ...(assets.children ?? []).filter(node => node.path !== SCENES),
      { name: 'scenes', path: SCENES, children: [twoD, threeD].filter(Boolean) },
    ]
  }
  return tree.filter(node => node !== legacy).concat(old ? [old] : [])
}

/** Legacy scene media still uses the same broker and directory restrictions.
 * Current mirrors live under the normal assets root. */
function isSceneAssetPath(relative) {
  return /^scenes\/[a-f0-9]{24}\/(models|textures|images)\/.+/u.test(relative)
}

module.exports = { mirrorProjectScenes, identifySceneFolders, isSceneAssetPath }
