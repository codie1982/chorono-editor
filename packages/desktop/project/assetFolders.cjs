const io = require('node:fs/promises')
const path = require('node:path')
const { ensureProjectDirectory, projectPath, readBounded, writeAtomic } = require('./files.cjs')

const MODES = ['2d', '3d']
const GROUPS = ['audio', 'fonts', 'images', 'models', 'other', 'textures', 'videos']
const MODE_INDEX = 'assets/asset-modes.chorono.json'

/** Keep editable organization in the mode folders. Canonical embedded assets
 * remain outside these folders so a move cannot break saved scene paths. */
async function ensureModeFolders(root) {
  for (const mode of MODES) {
    const base = 'assets/' + mode
    await ensureProjectDirectory(root, base)
    for (const group of GROUPS) await ensureProjectDirectory(root, base + '/' + group)
  }
}

/** Record current references separately from user-managed folders. A saved
 * asset may be visible in both modes when both source trees use its ID. */
async function writeModeAssetIndex(root, views) {
  const json = JSON.stringify(views)
  if (Buffer.byteLength(json) > 4 * 1024 * 1024) throw new Error('The project asset index is too large.')
  await writeAtomic(projectPath(root, MODE_INDEX, true), json)
}

/** Read a bounded derived index. Missing older indexes leave user folders
 * available before the next project save. */
async function attachModeAssets(root, assets) {
  if (!assets?.children) return
  let index
  try { index = JSON.parse((await readBounded(projectPath(root, MODE_INDEX), 4 * 1024 * 1024)).toString('utf8')) }
  catch { return }
  for (const kind of MODES) {
    const mode = assets.children.find(item => item.name === kind)
    if (!mode || !Array.isArray(index?.[kind])) continue
    mode.assetMembers = index[kind].filter(item => typeof item?.id === 'string' &&
      typeof item.path === 'string' && /^assets\/(audio|fonts|images|models|other|textures|videos)\/[^/\\]+$/u.test(item.path))
  }
}

/** Restrict changes to explicit mode organization paths, within the bounded
 * project tree. The stable mode roots and media categories cannot be moved. */
function modePath(relative, writableItem = false) {
  if (typeof relative !== 'string' || !/^assets\/(2d|3d)(\/|$)/u.test(relative)) throw new Error('Choose a folder inside a project mode.')
  const parts = relative.split('/')
  if (parts.length > 8 || (writableItem && (parts.length < 3 || (parts.length === 3 && GROUPS.includes(parts[2])))))
    throw new Error('Choose a custom asset folder or file.')
  return relative
}

/** Move a regular file or directory within this project without replacing an
 * existing item. Reserve empty directories before the atomic rename. */
async function moveEntry(from, to, directory) {
  if (directory) {
    await io.mkdir(to)
    try { await io.rename(from, to) }
    catch (failure) { await io.rmdir(to).catch(() => undefined); throw failure }
    return
  }
  await io.link(from, to)
  try { await io.unlink(from) }
  catch (failure) { await io.unlink(to).catch(() => undefined); throw failure }
}

/** Plan a recursive folder union before moving any files. Conflicting file
 * names and special entries fail preflight rather than overwriting anything. */
async function planMerge(from, to, moves, emptyDirs, budget) {
  for (const entry of await io.readdir(from, { withFileTypes: true })) {
    if (--budget.remaining < 0) throw new Error('This folder contains too many items to merge at once.')
    if (!entry.isDirectory() && !entry.isFile()) throw new Error('Folder merges support regular files and directories.')
    const source = path.join(from, entry.name), target = path.join(to, entry.name)
    const existing = await io.lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error })
    if (!existing) moves.push({ source, target, directory: entry.isDirectory() })
    else if (entry.isDirectory() && existing.isDirectory()) await planMerge(source, target, moves, emptyDirs, budget)
    else throw new Error('An item named "' + entry.name + '" already exists at the destination.')
  }
  emptyDirs.push(from)
}

/** Execute a single authorized organization operation. Merge rolls back
 * completed moves on failure. Only empty source directories are removed. */
async function changeAssetFolder(root, operation) {
  const destination = projectPath(root, modePath(operation?.destination))
  if (!(await io.lstat(destination)).isDirectory()) throw new Error('Choose a destination folder.')
  if (operation.kind === 'create') {
    const name = typeof operation.name === 'string' ? operation.name.trim() : ''
    if (!name || name.length > 72 || name.startsWith('.') || /[\p{Cc}<>:"/\\|?*]/u.test(name) || modePath(operation.destination).split('/').length >= 8)
      throw new Error('Enter a valid folder name of up to 72 characters.')
    await io.mkdir(projectPath(root, operation.destination + '/' + name, true))
    return
  }
  const source = projectPath(root, modePath(operation.source, true))
  const stats = await io.lstat(source)
  if (source === destination || destination.startsWith(source + path.sep)) throw new Error('A folder cannot be placed inside itself.')
  if (operation.kind === 'move') {
    if (!stats.isFile() && !stats.isDirectory()) throw new Error('Choose a regular file or folder.')
    await moveEntry(source, path.join(destination, path.basename(source)), stats.isDirectory())
    return
  }
  if (operation.kind !== 'merge' || !stats.isDirectory() || source.startsWith(destination + path.sep))
    throw new Error('Choose two separate folders to merge.')
  const moves = [], emptyDirs = [], completed = []
  await planMerge(source, destination, moves, emptyDirs, { remaining: 1000 })
  try {
    for (const move of moves) {
      await moveEntry(move.source, move.target, move.directory)
      completed.push(move)
    }
  } catch (failure) {
    for (const move of completed.reverse()) {
      try { await moveEntry(move.target, move.source, move.directory) }
      catch { throw new Error('The merge was interrupted. Some items remain in the destination folder.') }
    }
    throw failure
  }
  for (const directory of emptyDirs) await io.rmdir(directory).catch(() => undefined)
}

module.exports = { ensureModeFolders, writeModeAssetIndex, attachModeAssets, changeAssetFolder }
