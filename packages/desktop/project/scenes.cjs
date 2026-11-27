const { createHash } = require('node:crypto')
const { ensureProjectDirectory, mirrorAsset, projectPath, readBounded, writeAtomic } = require('./files.cjs')

const GROUPS = ['models', 'textures', 'images']
const INDEX = 'scene.chorono.json'
const INDEX_LIMIT = 1024 * 1024

/** Opaque stable project-owned directory name, independent of scene renames
 * and safe for legacy portable scene IDs from case-insensitive filesystems. */
function folderName(id) {
  return createHash('sha256').update(id).digest('hex').slice(0, 24)
}

/** Materialize the live scene organizer as additive folders and source
 * copies. The descriptor is replaceable metadata; existing user files and
 * previous asset revisions are left in place for Finder and project versions. */
async function mirrorProjectScenes(root, source) {
  await ensureProjectDirectory(root, 'assets/textures')
  await ensureProjectDirectory(root, 'scenes')
  const scenes = source.projectModelScenes ?? []
  if (!Array.isArray(scenes) || scenes.length > 1000) throw new Error('A folder project supports up to 1000 3D scenes.')
  const assets = new Map(source.assets.filter(asset => asset && typeof asset.id === 'string').map(asset => [asset.id, asset]))

  for (const scene of scenes) {
    if (typeof scene?.id !== 'string' || !scene.id || typeof scene.name !== 'string') throw new Error('Invalid project scene identity.')
    const directory = 'scenes/' + folderName(scene.id)
    await ensureProjectDirectory(root, directory)
    const files = []
    const model = scene.model3d
    const modelIds = [model?.assetId, ...Object.values(model?.content?.instances ?? {}).map(instance => instance?.assetId)]
    for (const group of GROUPS) {
      const subfolder = directory + '/' + group
      await ensureProjectDirectory(root, subfolder)
      const links = scene.assetGroups?.[group] ?? []
      if (!Array.isArray(links)) throw new Error('Invalid 3D scene asset links.')
      const ids = new Set(group === 'models' ? modelIds.concat(links) : links)
      for (const id of ids) {
        const asset = assets.get(id)
        const file = await mirrorAsset(root, subfolder, asset)
        if (!file) continue
        files.push({ id, group, file })
        if (group === 'textures') await mirrorAsset(root, 'assets/textures', asset)
      }
    }
    const descriptor = JSON.stringify({ version: 1, id: scene.id, name: scene.name, files }, null, 2)
    if (Buffer.byteLength(descriptor) > INDEX_LIMIT) throw new Error('A 3D scene has too many assets for its folder index.')
    await writeAtomic(projectPath(root, directory + '/' + INDEX, true), descriptor)
  }
}

/** Enrich only known scene folder entries with their saved identities. A
 * hand-created, damaged or stale descriptor never blocks the main file tree. */
async function identifySceneFolders(root, tree) {
  const scenes = tree.find(node => node.path === 'scenes')?.children ?? []
  await Promise.all(scenes.map(async folder => {
    if (!folder.children?.some(node => node.name === INDEX) || !/^[a-f0-9]{24}$/.test(folder.name)) return
    try {
      const descriptor = JSON.parse((await readBounded(projectPath(root, folder.path + '/' + INDEX), INDEX_LIMIT)).toString('utf8'))
      if (descriptor.version !== 1 || typeof descriptor.id !== 'string' || folderName(descriptor.id) !== folder.name || !Array.isArray(descriptor.files)) return
      folder.sceneId = descriptor.id
      folder.sceneFiles = descriptor.files.filter(link => typeof link?.id === 'string' && GROUPS.includes(link.group)
        && typeof link.file === 'string' && !!link.file && !link.file.startsWith('.') && !/[/\\\0]/u.test(link.file))
    } catch { /* The physical folders remain intact if the descriptor was edited. */ }
  }))
  return tree
}

/** Permit reads inside project-managed asset group directories. The common
 * projectPath broker still rejects links and traversal at every segment. */
function isSceneAssetPath(relative) {
  return /^scenes\/[a-f0-9]{24}\/(models|textures|images)\/.+/u.test(relative)
}

module.exports = { mirrorProjectScenes, identifySceneFolders, isSceneAssetPath }
