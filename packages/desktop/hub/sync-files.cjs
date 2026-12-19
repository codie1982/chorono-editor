const { createHash } = require('node:crypto')
const { join } = require('node:path')
const { readdir, lstat } = require('node:fs/promises')
const { ensureProjectDirectory, projectPath, readBounded, writeAtomic } = require('../project/files.cjs')

const { mediaDigest } = require('../project/managedMedia.cjs')

/** Hub's existing writable group is other. Reserve an exact, digest-bound
 * transport name and restore the editor's native path on download. */
function localMediaPath(relative) {
  return relative.replace(/^assets\/other\/chorono-frame-([a-f0-9]{64})\.png$/, 'assets/render-sequences/$1.png')
}

/** Only canonical frame addresses enter the transport namespace. */
function hubMediaPath(relative) {
  return relative.replace(/^assets\/render-sequences\/([a-f0-9]{64})\.png$/, 'assets/other/chorono-frame-$1.png')
}

const limit = 64 * 1024 ** 2
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const folders = /^(?:assets\/(?:raw|2d|3d|image|images|audio|videos|models|fonts|textures|other)(?:\/|$)|game(?:\/|$))/
const managed = /^assets\/scenes(?:\/3d(?:\/[a-f0-9]{24}(?:\/(?:models|textures|images)(?:\/.*)?)?)?)?$/i
const reserved = /^(?:game\/(?:config|settings)(?:\/|$)|assets\/asset-modes\.chorono\.json$)/i

/** Paths use the portable Editor's relative, non-hidden filesystem contract. */
function assetPath(path) {
  return typeof path === 'string' && path.length <= 768 && (folders.test(path) || managed.test(path)) && !reserved.test(path) &&
    path.split('/').length <= 8 && path.split('/').every(part => part.length <= 120 && part === part.normalize('NFC') &&
      part.trim() === part && !/^[.]|[ .]$|[<>:"\\|?*\p{Cc}]/u.test(part) &&
      !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part))
}

/** Enumerate physical writable assets and folders without following symlinks. */
async function snapshot(root, previous = new Map()) {
  const directories = []
  const files = new Map()
  const ignored = []
  let visited = 0
  async function walk(prefix) {
    const directory = projectPath(root, prefix)
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (++visited > 2500) throw new Error('The project contains too many entries to synchronize.')
      const physical = prefix + '/' + item.name
      if (physical === 'assets/render-sequences' && item.isDirectory()) { await walk(physical); continue }
      if (localMediaPath(physical) !== physical) { ignored.push(physical); continue }
      const relative = hubMediaPath(physical)
      if (physical !== relative && !item.isFile()) { ignored.push(physical); continue }
      if (!assetPath(relative)) continue
      if (item.isDirectory()) {
        directories.push(relative)
        await walk(relative)
      } else if (item.isFile()) {
        if (managed.test(relative) && !/^assets\/scenes\/3d\/[a-f0-9]{24}\/(?:models|textures|images)\//i.test(relative)) continue
        const filename = projectPath(root, physical)
        const stats = await lstat(filename, { bigint: true })
        if (!stats.isFile() || stats.size < 1 || stats.size > limit) { ignored.push(physical); continue }
        // In-memory only. Always re-read the bytes before upload or overwrite.
        const stamp = [stats.dev, stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].join('/')
        const cached = previous.get(relative)
        if (cached?.stamp === stamp) { files.set(relative, cached); continue }
        const bytes = await readBounded(filename, limit)
        const digest = hash(bytes)
        if (mediaDigest(physical) && mediaDigest(physical) !== digest) { ignored.push(physical); continue }
        files.set(relative, { hash: digest, size: bytes.length, stamp })
      }
    }
  }
  for (const prefix of ['assets', 'game']) {
    const present = await lstat(join(root, prefix)).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (present?.isDirectory()) await walk(prefix)
  }
  // A project containing only managed frames has no physical assets/other.
  // Include its transport parent in the regular folder sync so new Hub
  // projects can accept the frames. Folder deletion history still applies.
  if (!directories.includes('assets/other') && [...files.keys()].some(path => localMediaPath(path) !== path))
    directories.push('assets/other')
  return { directories, files, ignored }
}

/** Verify the content again after scanning, then read it from the authorized root. */
async function readLocal(root, relative, expected) {
  if (!assetPath(relative)) throw new Error('Invalid asset path.')
  const physical = localMediaPath(relative)
  const bytes = await readBounded(projectPath(root, physical), limit)
  const digest = hash(bytes)
  if ((mediaDigest(physical) && mediaDigest(physical) !== digest) || (expected && digest !== expected)) throw new Error('The local asset changed. Try again.')
  return bytes
}

/** Commit a remote file only while the local version matches the last scan. */
async function installRemote(root, relative, bytes, expected, expectedRemote, checkAccount) {
  if (!assetPath(relative) || !Buffer.isBuffer(bytes) || bytes.length > limit ||
      expectedRemote && hash(bytes) !== expectedRemote) throw new Error('The downloaded asset failed verification.')
  const physical = localMediaPath(relative)
  const address = mediaDigest(physical)
  if (address && (address !== hash(bytes) || expected)) throw Error('Cannot replace immutable project media.')
  const folder = physical.slice(0, physical.lastIndexOf('/'))
  await ensureProjectDirectory(root, folder)
  const target = projectPath(root, physical, true)
  const published = await writeAtomic(target, bytes, {
    exclusive: !expected,
    canPublish: async () => {
      checkAccount()
      if (!expected) return true
      let matches
      try { matches = hash(await readLocal(root, relative)) === expected } catch { return false }
      checkAccount()
      return matches
    },
  })
  if (!published) throw new Error('The local asset changed before download could finish.')
  return hash(bytes)
}
module.exports = { localMediaPath, assetPath, hash, installRemote, limit, readLocal, snapshot }
