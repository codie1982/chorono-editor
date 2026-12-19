const io = require('node:fs/promises')
const { constants } = require('node:fs')
const path = require('node:path')
const { ensureProjectDirectory, projectPath, readBounded, writeAtomic } = require('./files.cjs')
const { gameAssetLocation } = require('./gameFolders.cjs')

const { managedMedia } = require('./managedMedia.cjs')

/** Check the final relative name even when a user file enters via merge. */
function userDestination(root, relative) {
  if (managedMedia(relative)) throw Error('This name is reserved for project media.')
  return projectPath(root, relative, true)
}

const MODES = ['2d', '3d', 'image']
const GROUPS = ['audio', 'fonts', 'images', 'models', 'other', 'textures', 'videos']
const MODE_INDEX = 'assets/asset-modes.chorono.json'

/** Ensure the shared Raw directory and mode folders used for user assets.
 * Embedded assets keep their canonical paths independently of these folders. */
async function ensureModeFolders(root) {
  await ensureProjectDirectory(root, 'assets/raw')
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

/** Identify editable media slots. Protect generated media at the library and
 * scene roots so renaming or moving a file cannot invalidate saved references. */
function assetLocation(relative, directory) {
  if (typeof relative !== 'string') return
  const parts = relative.split('/')
  if (parts[0] === 'game') return gameAssetLocation(parts, directory)
  const [, group] = parts
  if (parts.length > 8) return
  if (parts[0] === 'assets' && (group === 'raw' || MODES.includes(group))) {
    if (parts.length === 2 || (MODES.includes(group) && parts.length === 3 && GROUPS.includes(parts[2]))) {
      return directory ? 'root' : undefined
    }
    return 'entry'
  }
  const mediaRoot = /^assets\/(?:audio|fonts|images|models|other|textures|videos)(?:\/|$)/u.test(relative) ? 2
    : /^(?:assets\/scenes\/3d\/|scenes\/)[a-f0-9]{24}\/(?:models|textures|images)(?:\/|$)/u.test(relative)
      ? (parts[0] === 'assets' ? 5 : 3) : 0
  if (!mediaRoot) return
  if (parts.length === mediaRoot) return directory ? 'root' : undefined
  if (managedMedia(relative)) return
  return 'entry'
}

/** Add file capabilities to the public tree snapshot without exposing host paths. */
function describeAssetLocations(entries) {
  for (const entry of entries) {
    const location = assetLocation(entry.path, !!entry.children)
    if (location) entry.assetLocation = location
    if (entry.children) describeAssetLocations(entry.children)
  }
}

/** Resolve an editable asset destination and leave its contents untouched. */
async function assetDestination(root, relative) {
  if (!assetLocation(relative, true) || relative.split('/').length >= 8) {
    throw new Error('Choose a folder inside a project mode, media group or Raw.')
  }
  const folder = projectPath(root, relative)
  if (!(await io.lstat(folder)).isDirectory()) throw new Error('Choose a destination folder.')
  return folder
}

/** Validate a new path segment before the caller reserves a filesystem name. */
function assetName(value, limit) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > limit || name.startsWith('.') || /[\p{Cc}<>:"/\\|?*]/u.test(name)) {
    throw new Error('Enter a valid name of up to ' + limit + ' characters.')
  }
  return name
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

/** Resolve a missing path without masking access and other filesystem errors. */
function statIfPresent(filename) {
  return io.lstat(filename).catch(error => { if (error.code !== 'ENOENT') throw error })
}

/** Stage whole file/folder copies in the destination filesystem, then publish
 * them without overwriting. Roll back earlier publications if a later one fails. */
async function copyEntries(entries, destination) {
  const planned = []
  const names = new Set()
  for (const { source, target } of entries) {
    const stats = await io.lstat(source)
    if (!stats.isFile() && !stats.isDirectory()) throw new Error('Choose regular files or folders.')
    if (source === destination || destination.startsWith(source + path.sep)) {
      throw new Error('A folder cannot be placed inside itself.')
    }
    const name = path.basename(target).normalize('NFC').toLowerCase()
    if (names.has(name) || await statIfPresent(target)) throw new Error('An item named "' + path.basename(target) + '" already exists.')
    names.add(name)
    planned.push({ source, target, directory: stats.isDirectory() })
  }
  const staging = await io.mkdtemp(path.join(destination, '.chorono-copy-'))
  const published = []
  try {
    for (const [index, item] of planned.entries()) {
      item.staged = path.join(staging, String(index))
      if (!item.directory) await io.copyFile(item.source, item.staged, constants.COPYFILE_EXCL)
      else await io.cp(item.source, item.staged, {
        recursive: true, force: false, errorOnExist: true,
        async filter(candidate) {
          const entry = await io.lstat(candidate)
          if (!entry.isFile() && !entry.isDirectory()) throw new Error('Folders can contain only regular files and directories.')
          return true
        },
      })
    }
    for (const item of planned) {
      await moveEntry(item.staged, item.target, item.directory)
      published.push(item)
    }
  } catch (failure) {
    for (const item of published.reverse()) {
      try { await moveEntry(item.target, item.staged, item.directory) }
      catch { throw new Error('The copy was interrupted. Some items remain in the destination folder.') }
    }
    throw failure
  } finally { await io.rm(staging, { recursive: true, force: true }) }
}

/** Copy files or folders selected by native drag or a picker. Renderer strings
 * never reach this operation directly. The destination is inside the project. */
async function importAssetFiles(root, relative, paths) {
  const destination = await assetDestination(root, relative)
  if (!Array.isArray(paths) || !paths.length || paths.length > 100 ||
      paths.some(source => typeof source !== 'string' || !path.isAbsolute(source))) {
    throw new Error('Choose up to 100 local files or folders.')
  }
  const entries = []
  for (const source of paths) {
    if ((await io.lstat(source)).isSymbolicLink()) throw new Error('Choose regular files or folders.')
    const name = path.basename(source)
    if (name.startsWith('.')) throw new Error('Choose a visible file or folder.')
    entries.push({ source: await io.realpath(source), target: userDestination(root, relative + '/' + name) })
  }
  await copyEntries(entries, destination)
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
  if (operation?.kind === 'create') {
    await assetDestination(root, operation.destination)
    const name = assetName(operation.name, 72)
    await io.mkdir(userDestination(root, operation.destination + '/' + name))
    return
  }
  const source = projectPath(root, operation?.source)
  const stats = await io.lstat(source)
  if (assetLocation(operation.source, stats.isDirectory()) !== 'entry' || (!stats.isFile() && !stats.isDirectory())) {
    throw new Error('Choose a custom asset folder or file.')
  }
  if (operation.kind === 'rename') {
    const name = assetName(operation.name, 200)
    const target = userDestination(root, path.posix.dirname(operation.source) + '/' + name)
    if (source === target) return
    const existing = await statIfPresent(target)
    // On case-insensitive volumes a case-only rename resolves to the same entry.
    if (existing && existing.dev === stats.dev && existing.ino === stats.ino &&
        !(await io.readdir(path.dirname(target))).includes(name)) await io.rename(source, target)
    else await moveEntry(source, target, stats.isDirectory())
    return
  }
  const destination = await assetDestination(root, operation.destination)
  if (source === destination || destination.startsWith(source + path.sep)) throw new Error('A folder cannot be placed inside itself.')
  if (operation.kind === 'move' || operation.kind === 'copy') {
    const original = path.basename(source)
    let name = original
    if (operation.kind === 'copy' && path.dirname(source) === destination) {
      const extension = stats.isFile() ? path.extname(original) : ''
      const stem = path.basename(original, extension)
      for (let copy = 1; copy <= 1000; copy++) {
        name = stem + (copy === 1 ? ' copy' : ' copy ' + copy) + extension
        if (!await statIfPresent(path.join(destination, name))) break
      }
    }
    const target = userDestination(root, operation.destination + '/' + name)
    if (operation.kind === 'copy') await copyEntries([{ source, target }], destination)
    else if (source !== target) await moveEntry(source, target, stats.isDirectory())
    return
  }
  if (operation.kind !== 'merge' || !stats.isDirectory() || source.startsWith(destination + path.sep))
    throw new Error('Choose two separate folders to merge.')
  const moves = [], emptyDirs = [], completed = []
  await planMerge(source, destination, moves, emptyDirs, { remaining: 1000 })
  for (const move of moves) userDestination(root, path.relative(root, move.target).split(path.sep).join('/'))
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

module.exports = { ensureModeFolders, writeModeAssetIndex, attachModeAssets, describeAssetLocations, changeAssetFolder, importAssetFiles }
