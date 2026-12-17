const fs = require('node:fs')
const io = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

const SCENE_LIMIT = 64 * 1024 ** 2
const MANIFEST = 'project.chorono.json'
const SCENE = 'content/main.chorono.json'
const FOLDERS = [
  'content', 'assets', 'assets/images', 'assets/videos', 'assets/audio', 'assets/models',
  'assets/fonts', 'assets/other', 'assets/textures', 'assets/raw', 'scenes', 'output', 'output/render', 'runtime', 'versions',
]
const TYPES = {
  image: 'images', video: 'videos', audio: 'audio', model3d: 'models',
  font: 'fonts', svg: 'images', spriteSheet: 'images', gif: 'images',
}
const EXTENSIONS = new Map(Object.entries({
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
  'image/svg+xml': '.svg', 'video/mp4': '.mp4', 'video/webm': '.webm',
  'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a',
  'model/gltf-binary': '.glb', 'model/gltf+json': '.gltf', 'font/woff2': '.woff2',
  'font/woff': '.woff', 'font/ttf': '.ttf', 'font/otf': '.otf', 'application/json': '.json',
}))

/** Project paths are relative to a canonical, picker-authorized root. Reject
 * links at every segment, even inside established output folders. */
function projectPath(root, relative, missingLeaf = false) {
  if (fs.realpathSync(root) !== root) throw new Error('The project folder has moved.')
  if (relative === '') return root
  if (typeof relative !== 'string' || relative.length > 2048 || relative.includes('\\')) throw new Error('Invalid project path.')
  const names = relative.split('/')
  if (names.some(name => !name || name === '.' || name === '..' || name.startsWith('.') || name.includes('\0'))) {
    throw new Error('Invalid project path.')
  }
  let current = root
  for (const [index, name] of names.entries()) {
    current = path.join(current, name)
    const info = fs.lstatSync(current, { throwIfNoEntry: false })
    if (index === names.length - 1 && !info && missingLeaf) return current
    if (!info || info.isSymbolicLink() || (index < names.length - 1 && !info.isDirectory())) {
      throw new Error('The project item is missing or links outside its folder.')
    }
  }
  return current
}

/** Read a bounded plain file through the same handle used to check its size. */
async function readBounded(filename, limit) {
  const file = await io.open(filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > limit) throw new Error('The project file is too large or unreadable.')
    const content = await file.readFile()
    if (content.length > limit) throw new Error('The project file exceeds the size limit.')
    return content
  } finally { await file.close() }
}

/** Sync a directory entry where supported. Publication already succeeded when
 * this runs. A failed directory flush cannot safely be reported as a rollback. */
async function syncParent(filename) {
  if (process.platform === 'win32') return
  const directory = await io.open(path.dirname(filename), fs.constants.O_RDONLY | fs.constants.O_DIRECTORY)
  try { await directory.sync() } finally { await directory.close() }
}

/** Flush and close a private sibling before checking publication permission.
 * Return false on cancellation, throw for pre-publication failure. Exclusive
 * creation never overwrites. Report durability uncertainty separately because
 * another writer may already have observed the new directory entry. */
async function writeAtomic(filename, content, { exclusive = false, canPublish, onSyncError } = {}) {
  const temporary = path.join(path.dirname(filename), '.chorono-' + randomUUID())
  let cleanup = true
  try {
    try { await io.writeFile(temporary, content, { flag: 'wx', mode: 0o600, flush: true }) }
    catch (error) { if (error.code === 'EEXIST') cleanup = false; throw error }
    const stat = await io.lstat(temporary)
    if (!stat.isFile() || stat.size !== Buffer.byteLength(content)) throw new Error('Incomplete temporary file.')
    if (canPublish && !await canPublish()) return false
    if (exclusive) await io.link(temporary, filename)
    else { await io.rename(temporary, filename); cleanup = false }
    if (onSyncError) {
      try { await syncParent(filename) } catch (error) { onSyncError(error) }
    }
    return true
  } finally {
    if (cleanup) await io.rm(temporary, { force: true }).catch(() => {})
  }
}

/** The renderer retains full scene validation and compatibility conversion.
 * Main checks the bounded envelope before storing or extracting local media. */
function parseScene(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > SCENE_LIMIT) throw new Error('Project scene exceeds 64 MiB.')
  const scene = JSON.parse(text)
  if (!scene || typeof scene.composition?.id !== 'string' || !Array.isArray(scene.assets) ||
      !Array.isArray(scene.layers) || !Array.isArray(scene.timelines)) throw new Error('Invalid Chorono scene.')
  return scene
}

/** Use human-readable stems with a stable hash for imported source copies. */
function safeName(value, fallback = 'Untitled Project') {
  return value.normalize('NFC').replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '-')
    .trim().replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 72).trim() || fallback
}

/** Copy one embedded asset to a project directory and return its stable
 * basename. The portable source remains authoritative, including versions. */
async function mirrorAsset(root, directory, asset, describeOnly = false) {
  if (typeof asset?.url !== 'string') return null
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i.exec(asset.url)
  if (!match) return null
  const data = Buffer.from(match[2], 'base64')
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 16)
  const original = asset.storage?.originalFileName || asset.name || 'asset'
  const extension = path.extname(String(original)).toLowerCase()
  const fallback = /^[.][a-z0-9]{1,8}$/.test(extension) ? extension : '.bin'
  const suffix = EXTENSIONS.get(match[1].toLowerCase()) || fallback
  const stem = safeName(path.basename(String(original), path.extname(String(original))), 'asset')
  const name = stem + '-' + hash + suffix
  if (describeOnly) return name
  const filename = projectPath(root, directory + '/' + name, true)
  if (!fs.existsSync(filename)) await writeAtomic(filename, data)
  return name
}

/** Mirror one shared media source and return a project-relative path.
 * External media keeps its original reference and is never fetched here. */
async function mirrorLibraryAsset(root, asset, describeOnly = false) {
  const group = Object.hasOwn(TYPES, asset?.type) ? TYPES[asset.type] : 'other'
  const directory = 'assets/' + group
  const filename = await mirrorAsset(root, directory, asset, describeOnly)
  return filename ? directory + '/' + filename : null
}

/** Create one validated directory segment of a folder the project owns. */
async function ensureProjectDirectory(root, relative) {
  const absolute = projectPath(root, relative, true)
  try { await io.mkdir(absolute) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
  if (!fs.lstatSync(absolute).isDirectory()) throw new Error('A project folder path is occupied by a file.')
}

/** List a bounded, relative tree. Hidden files, links and unrelated roots
 * are omitted. Listing never reads asset or render contents. */
async function listTree(root, manifests) {
  let remaining = 1000
  async function list(relative, depth) {
    if (depth > 8 || remaining <= 0) return []
    const folder = await io.opendir(projectPath(root, relative))
    const entries = []
    for await (const item of folder) {
      if (item.name.startsWith('.') || item.isSymbolicLink() || (!item.isDirectory() && !item.isFile())) continue
      if (!relative && !manifests.includes(item.name)) continue
      // Scene render internals are exposed through the published job index.
      if (relative === 'output/render' && /^[\da-f]{24}$/.test(item.name)) continue
      if (remaining-- <= 0) break
      const child = relative ? relative + '/' + item.name : item.name
      entries.push({ name: item.name, path: child, ...(item.isDirectory() ? { children: await list(child, depth + 1) } : {}) })
    }
    return entries.sort((a, b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name))
  }
  return list('', 0)
}

module.exports = { MANIFEST, SCENE, FOLDERS, SCENE_LIMIT, projectPath, readBounded, writeAtomic, parseScene, safeName, mirrorLibraryAsset, mirrorAsset, ensureProjectDirectory, listTree }
