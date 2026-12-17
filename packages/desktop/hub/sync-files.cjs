const { createHash } = require('node:crypto')
const { join } = require('node:path')
const { readdir, lstat } = require('node:fs/promises')
const { ensureProjectDirectory, projectPath, readBounded, writeAtomic } = require('../project/files.cjs')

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
      const relative = prefix + '/' + item.name
      if (!assetPath(relative)) continue
      if (item.isDirectory()) {
        directories.push(relative)
        await walk(relative)
      } else if (item.isFile()) {
        if (managed.test(relative) && !/^assets\/scenes\/3d\/[a-f0-9]{24}\/(?:models|textures|images)\//i.test(relative)) continue
        const filename = projectPath(root, relative)
        const stats = await lstat(filename, { bigint: true })
        if (!stats.isFile() || stats.size < 1 || stats.size > limit) { ignored.push(relative); continue }
        // In-memory only. Always re-read the bytes before upload or overwrite.
        const stamp = [stats.dev, stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].join('/')
        const cached = previous.get(relative)
        if (cached?.stamp === stamp) { files.set(relative, cached); continue }
        const bytes = await readBounded(filename, limit)
        files.set(relative, { hash: hash(bytes), size: bytes.length, stamp })
      }
    }
  }
  for (const prefix of ['assets', 'game']) {
    const present = await lstat(join(root, prefix)).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (present?.isDirectory()) await walk(prefix)
  }
  return { directories, files, ignored }
}

/** Verify the content again after scanning, then read it from the authorized root. */
async function readLocal(root, relative, expected) {
  if (!assetPath(relative)) throw new Error('Invalid asset path.')
  const bytes = await readBounded(projectPath(root, relative), limit)
  if (expected && hash(bytes) !== expected) throw new Error('The local asset changed. Try again.')
  return bytes
}

/** Commit a remote file only while the local version matches the last scan. */
async function installRemote(root, relative, bytes, expected, expectedRemote, checkAccount) {
  if (!assetPath(relative) || !Buffer.isBuffer(bytes) || bytes.length > limit ||
      expectedRemote && hash(bytes) !== expectedRemote) throw new Error('The downloaded asset failed verification.')
  const folder = relative.slice(0, relative.lastIndexOf('/'))
  await ensureProjectDirectory(root, folder)
  const target = projectPath(root, relative, true)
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
module.exports = { assetPath, hash, installRemote, limit, readLocal, snapshot }
