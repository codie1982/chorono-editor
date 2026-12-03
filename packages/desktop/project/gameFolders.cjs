const folders = require('./game-folders.json')
const { ensureProjectDirectory } = require('./files.cjs')

/** Folder-project mirrors belong to the existing ProjectStore root. Game source
 * continues to live in the portable editor session, including its history. */
async function ensureGameFolders(root) {
  await ensureProjectDirectory(root, 'game')
  for (const name of Object.keys(folders)) await ensureProjectDirectory(root, 'game/' + name)
}

/** Check the native envelope for an authored game before creating its folders. */
function hasGameSource(scene) {
  const source = scene?.editorSession?.gameWorkspace?.present
  return scene?.editorSession?.version === 3 && source?.version === 1 && Array.isArray(source.games) && source.games.length > 0
}

/** Classify Game destinations without granting editing on reserved settings
 * directories or moving built-in library folders. */
function gameAssetLocation(parts, directory) {
  if (parts[0] !== 'game' || parts.length > 8 || ['config', 'settings'].includes(parts[1]?.toLowerCase())) return
  if (parts.length === 1 || (parts.length === 2 && Object.hasOwn(folders, parts[1].toLowerCase()))) return directory ? 'root' : undefined
  return 'entry'
}

module.exports = { ensureGameFolders, hasGameSource, gameAssetLocation }
