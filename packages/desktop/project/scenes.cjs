const { version: editorVersion } = require('../package.json')
const { createHash } = require('node:crypto')
const { lstat, opendir } = require('node:fs/promises')
const { ensureProjectDirectory, mirrorAsset, mirrorLibraryAsset, projectPath, readBounded, writeAtomic, SCENE_LIMIT } = require('./files.cjs')

const { ensureModeFolders, writeModeAssetIndex } = require('./assetFolders.cjs')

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
function project2DEntries(project) {
  const session = project.editorSession
  const workspace = [2, 3].includes(session?.version) ? session.workspace2D : { activeId: 'main', scenes: [{ id: 'main' }] }
  if (!Array.isArray(workspace?.scenes) || workspace.scenes.length > SCENE_LIMITS['2d']) throw new Error('Invalid project 2D scene list.')
  const ids = new Set()
  const scenes = workspace.scenes.map(entry => {
    const { id, playhead } = entry
    const scene = id === workspace.activeId ? project : entry.present
    if (typeof id !== 'string' || !id || ids.has(id) || typeof scene?.composition?.id !== 'string' || !Array.isArray(scene.assets)) {
      throw new Error('Invalid saved 2D scene.')
    }
    ids.add(id)
    return { id, playhead, scene }
  })
  if (!ids.has(workspace.activeId)) throw new Error('Missing active 2D scene.')
  const internal = project.implicitCanvas === true && !project.layers?.length && scenes.length === 1
  return { activeId: workspace.activeId, scenes: internal ? [] : scenes }
}

/** Resolve shared embedded media only when materializing scene files. */
function project2DScenes(project) {
  const { scenes } = project2DEntries(project)
  const media = new Map((project.editorSession?.media ?? []).map(entry =>
    [entry.key, entry.presentAssetIndex === undefined ? entry.dataUrl : project.assets[entry.presentAssetIndex]?.url]))
  return scenes.map(({ id, playhead, scene }) => {
    const { editorSession: _, projectModelScenes: __, choronoSource: ___, implicitCanvas: ____, ...source } = scene
    const assets = scene.assets.map(asset => {
      const url = media.get(asset?.url) ?? asset?.url
      if (typeof url === 'string' && url.startsWith('chorono-session-media:')) throw new Error('Missing project 2D scene media.')
      return { ...asset, url }
    })
    return { id, name: source.composition.id, playhead, source: { ...source, assets } }
  })
}

/** A generated preview is optional and stays on its verified project path. */
async function previewPath(root, relative) {
  try {
    const preview = await lstat(projectPath(root, relative))
    if (preview.isFile() && preview.size <= PREVIEW_LIMIT) return relative
  } catch { /* Older projects and scenes without a capture have no thumbnail. */ }
}

/** Project Center reads stable scene IDs, dimensions and available captures
 * from saved source. Embedded media and history stay in the broker. */
async function describeProjectViewports(root, project) {
  const { activeId, scenes } = project2DEntries(project)
  const models = project.projectModelScenes ?? []
  if (!Array.isArray(models) || models.length > SCENE_LIMITS['3d']) throw new Error('Invalid project 3D scene list.')
  const describe = async (kind, id, name, size, active) => {
    if (typeof id !== 'string' || !id || typeof name !== 'string') throw new Error('Invalid saved viewport identity.')
    const { width, height } = size ?? {}
    return { id, name, active, size: width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height) ? { width, height } : undefined,
      preview: await previewPath(root, SCENES + '/' + kind + '/' + folderName(id) + '/' + PREVIEW) }
  }
  return {
    '2d': await Promise.all(scenes.map(({ id, scene }) => describe('2d', id, scene.composition.id, scene.composition, id === activeId))),
    '3d': await Promise.all(models.map(model => describe('3d', model?.id, model?.name, model?.model3d?.render))),
  }
}

/** Browse one bounded managed preview without gaining general file access. */
async function readProjectPreview(root, relative) {
  if (typeof relative !== 'string' || !/^assets\/scenes\/(2d|3d)\/[a-f0-9]{24}\/preview\.webp$/u.test(relative))
    throw new Error('Choose a managed scene preview.')
  return new Uint8Array(await readBounded(projectPath(root, relative), PREVIEW_LIMIT))
}

/** Publish the bounded scene payload before its small tree index. Both paths
 * are derived from known parent directories and stable scene identity. */
async function writeScene(root, directory, metadata, source, diskRevision, compare) {
  const start = { kind: metadata.kind, id: metadata.id }
  const choronoSource = { version: 1, editorVersion, kind: metadata.kind, documents: [start], start }
  const json = JSON.stringify({ ...metadata, ...source, choronoSource }, null, 2)
  const digest = bytes => createHash('sha256').update(bytes).digest('hex')
  const sceneHash = digest(json)
  if (compare?.hashes) { compare.hashes.set(directory, sceneHash); return }
  const index = JSON.stringify({ ...metadata, sceneHash, diskRevision }, null, 2)
  if (Buffer.byteLength(json) > SCENE_LIMIT || Buffer.byteLength(index) > INDEX_LIMIT) throw new Error('A project scene file exceeds its size limit.')
  const file = projectPath(root, directory + '/' + SOURCE, true)
  const descriptor = projectPath(root, directory + '/' + INDEX, true)
  const managed = await readBounded(descriptor, INDEX_LIMIT).then(bytes => JSON.parse(bytes.toString('utf8')))
    .catch(error => { if (error.code !== 'ENOENT') throw error })
  const matches = async () => {
    try {
      const actual = digest(await readBounded(file, SCENE_LIMIT))
      // Never trust a legacy scene ID alone. Reconstruct the previous view
      // from the verified portable backup, without writing old media.
      if (actual === sceneHash) return true
      if (managed?.sceneHash) return managed.sceneHash === actual
      return managed?.id === metadata.id && !!compare?.previous && (await compare.previous()).get(directory) === actual
    } catch (error) { if (error.code === 'ENOENT') return true; throw error }
  }
  if (!await writeAtomic(file, json, { canPublish: matches })) throw new Error('A scene copy was edited outside Chorono.')
  await writeAtomic(descriptor, index)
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

/** Detect links to known asset IDs in mode-owned source, including older
 * serialized fields. Embedded asset tables and editor history are excluded. */
function referencedModeAssets(source, ids) {
  const found = new Set(), stack = [source]
  while (stack.length) {
    const value = stack.pop()
    if (typeof value === 'string' && ids.has(value)) found.add(value)
    else if (value && typeof value === 'object') {
      for (const field of Object.keys(value)) {
        if (!['assets', 'editorSession', 'projectModelScenes', 'assetCollections'].includes(field)) stack.push(value[field])
      }
    }
  }
  return found
}

/** Validate scene and media references before publishing the primary project
 * file. This preparation is pure and leaves its inputs intact. */
function prepareProjectSceneMirrors(project) {
  const scenes2D = project2DScenes(project), models = project.projectModelScenes ?? []
  if (!Array.isArray(models) || models.length > SCENE_LIMITS['3d']) throw new Error('A folder project supports up to 1000 3D scenes.')
  for (const scene of models) {
    if (typeof scene?.id !== 'string' || !scene.id || typeof scene.name !== 'string') throw new Error('Invalid project scene identity.')
    if (GROUPS.some(group => !Array.isArray(scene.assetGroups?.[group] ?? []))) throw new Error('Invalid 3D scene asset links.')
  }
  const assets = new Map(project.assets.filter(asset => typeof asset?.id === 'string').map(asset => [asset.id, asset]))
  return { scenes2D, models, assets, originalAssets: project.assets }
}

/** Materialize each saved scene under assets/scenes. 2D sources refer to
 * shared media paths; 3D retains organizer groups and their editable source.
 * Files are saved views of the portable workspace, which remains the owner
 * of shared assets, Undo/Redo and scene switching. Legacy folders are kept. */
async function mirrorProjectScenes(root, { scenes2D, models, assets, originalAssets }, previews, diskRevision, compare) {
  const describeOnly = !!compare?.hashes
  const directoryFor = async relative => { if (!describeOnly) await ensureProjectDirectory(root, relative) }
  const mirrored = new Map()
  const sharedPath = async asset => {
    let byUrl = mirrored.get(asset?.id)
    if (!byUrl) { byUrl = new Map(); mirrored.set(asset?.id, byUrl) }
    if (!byUrl.has(asset?.url)) byUrl.set(asset?.url, await mirrorLibraryAsset(root, asset, describeOnly))
    return byUrl.get(asset?.url)
  }
  if (!describeOnly) await ensureModeFolders(root)
  const allAssetIds = new Set([...assets.keys(), ...scenes2D.flatMap(entry => entry.source.assets.map(asset => asset?.id))])
  const modelAssetIds = referencedModeAssets(models, allAssetIds)
  const graphicsAssetIds = referencedModeAssets(scenes2D.map(entry => entry.source), allAssetIds)
  const modeViews = { '2d': new Map(), '3d': new Map(), image: new Map() }
  const registerGraphics = (asset, file) => {
    if (file && asset.editableImage) modeViews.image.set(file, { id: asset.id, path: file })
    if (file && (graphicsAssetIds.has(asset.id) || (!asset.editableImage && !modelAssetIds.has(asset.id)))) modeViews['2d'].set(file, { id: asset.id, path: file })
  }
  await directoryFor('assets/textures')
  await directoryFor(SCENES)
  await directoryFor(SCENES + '/2d')
  await directoryFor(SCENES + '/3d')
  // Keep the active scene's library filename for a shared ID/source revision.
  for (const asset of originalAssets) {
    const file = await sharedPath(asset)
    registerGraphics(asset, file)
    if (file && modelAssetIds.has(asset.id)) modeViews['3d'].set(file, { id: asset.id, path: file })
  }
  for (const { id, name, source, playhead } of scenes2D) {
    const directory = SCENES + '/2d/' + folderName(id)
    await directoryFor(directory)
    const localAssets = []
    for (const asset of source.assets) {
      const file = await sharedPath(asset)
      registerGraphics(asset, file)
      localAssets.push(file ? { ...asset, url: file, storage: { ...asset.storage, mode: 'projectPackage' } } : asset)
    }
    await writeScene(root, directory, { version: 1, kind: '2d', id, name }, { playhead, source: { ...source, assets: localAssets } }, diskRevision, compare)
    if (!describeOnly) await writePreview(root, directory, previews?.['2d']?.[id])
  }
  for (const scene of models) {
    const directory = SCENES + '/3d/' + folderName(scene.id)
    await directoryFor(directory)
    const files = []
    const model = scene.model3d
    const modelIds = [model?.assetId, ...Object.values(model?.content?.instances ?? {}).map(instance => instance?.assetId)]
    for (const group of GROUPS) {
      const subfolder = directory + '/' + group
      await directoryFor(subfolder)
      const links = scene.assetGroups?.[group] ?? []
      for (const id of new Set(group === 'models' ? modelIds.concat(links) : links)) {
        const asset = assets.get(id)
        const file = await mirrorAsset(root, subfolder, asset, describeOnly)
        if (!file) continue
        files.push({ id, group, file })
        if (!describeOnly && group === 'textures') await mirrorAsset(root, 'assets/textures', asset)
      }
    }
    await writeScene(root, directory, { version: 1, kind: '3d', id: scene.id, name: scene.name, files },
      { model3d: model, assetGroups: scene.assetGroups }, diskRevision, compare)
    if (!describeOnly) await writePreview(root, directory, previews?.['3d']?.[scene.id])
  }
  if (!describeOnly) await writeModeAssetIndex(root, { image: Array.from(modeViews.image.values()), '2d': Array.from(modeViews['2d'].values()), '3d': Array.from(modeViews['3d'].values()) })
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
        const scenePreview = legacy ? undefined : await previewPath(root, folderPath + '/' + PREVIEW)
        result.push({ ...folder, scenePreview, sceneId: descriptor.id, sceneSource: { name: SOURCE, path: sourcePath },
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

module.exports = { project2DEntries, prepareProjectSceneMirrors, mirrorProjectScenes, identifySceneFolders, isSceneAssetPath, describeProjectViewports, readProjectPreview }
