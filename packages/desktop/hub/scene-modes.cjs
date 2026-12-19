const { lstat } = require('node:fs/promises')
const { parseScene, projectPath, readBounded, SCENE, SCENE_LIMIT } = require('../project/files.cjs')
const { project2DEntries } = require('../project/scenes.cjs')

/** The initial main canvas and its first empty timeline are implicit. Additional
 * canvases are intentional even before the user paints their first layer. */
function authoredCanvas({ id, scene }) {
  return id !== 'main' || scene.layers?.length > 0 || scene.timelines?.length > 1 ||
    scene.timelines?.some(timeline => timeline.tracks?.length || timeline.layerIds?.length) ||
    scene.triggers?.length || scene.bindings?.length || scene.parameters?.length
}

/** Use present documents only. History, previews, loose files and mirrored
 * scene directories can all outlive the original document. */
function sceneModes(project) {
  const { scenes } = project2DEntries(project)
  const models = project.projectModelScenes ?? []
  if (!Array.isArray(models) || models.some(model => !model?.id)) throw new Error('Invalid saved 3D scenes.')
  const modes = []
  if ([project, ...scenes.map(entry => entry.scene)].some(scene => scene.assets.some(asset => {
    const doc = asset?.editableImage
    return doc?.id && Array.isArray(doc.layers) && Array.isArray(doc.frames) && doc.frames.length
  }))) modes.push('image')
  if (project.choronoSource?.documents?.some(item => item.kind === '2d') && scenes.length || scenes.some(authoredCanvas)) modes.push('2d')
  if (models.length) modes.push('3d')
  return modes
}

/** Reuse the in-memory classification until an atomic save replaces the
 * workspace. Never retain or transfer the source or any document names. */
async function scanScenes(root, previous) {
  const path = projectPath(root, SCENE)
  const stats = await lstat(path, { bigint: true })
  const stamp = [stats.dev, stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].join('/')
  if (previous?.stamp === stamp) return previous
  const source = await readBounded(path, SCENE_LIMIT)
  return { stamp, modes: sceneModes(parseScene(source.toString('utf8'))) }
}

module.exports = { sceneModes, scanScenes }
