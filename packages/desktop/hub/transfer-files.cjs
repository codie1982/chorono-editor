const { posix } = require('node:path')
const { lstat, statfs } = require('node:fs/promises')
const { projectPath, ensureProjectDirectory } = require('../project/files.cjs')
const { localMediaPath, assetPath, hash, limit, readLocal } = require('./sync-files.cjs')

/** Capture the account generation before any asynchronous work, even a disk read.
 * Reauthentication with the same profile still invalidates the previous operation. */
function captureSession(account, owner = account.state().profile?.id) {
  const epoch = account.epoch?.()
  function check() {
    if (!owner || account.state().profile?.id !== owner || account.epoch?.() !== epoch)
      throw new Error('The account changed. Review downloads again.')
  }
  check()
  return { owner, epoch, check }
}

/** Decide both upload and download direction without fetching legacy bytes.
 * A hashless object can only reuse a verified baseline for the same asset ID. */
function direction(asset, current, known) {
  if (!asset) return current ? 'upload' : 'same'
  if (!current) return 'missing'
  const incoming = asset.hash || (known?.id === asset.id ? known.hash : undefined)
  if (current === incoming) return 'same'
  if (!incoming) return 'unverified'
  if (known?.hash === current) return 'update'
  if (known?.hash === incoming) return 'upload'
  return 'conflict'
}

/** The desktop service may only write portable asset paths within an authorized root.
 * Do not follow symlinks, even while inspecting a destination that does not yet exist. */
async function localHash(root, relative) {
  if (!assetPath(relative)) throw Error('Choose a valid asset destination.')
  const parts = localMediaPath(relative).split('/')
  for (let i = 1; i <= parts.length; i++) {
    const target = projectPath(root, parts.slice(0, i).join('/'), true)
    const info = await lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error })
    if (!info) return undefined
    if (i === parts.length) {
      if (!info.isFile()) throw Error('A folder occupies the asset destination.')
      return hash(await readLocal(root, relative))
    }
  }
}

/** Allocate a separate deterministic name for a divergent pair. Never replace a prior copy. */
function copyPath(path, asset) {
  const { dir, name, ext } = posix.parse(path)
  const suffix = '-hub-' + (asset.hash || asset.id).slice(0, 12) + ext
  const output = posix.join(dir, name.slice(0, Math.max(1, 120 - suffix.length)) + suffix)
  if (!assetPath(output)) throw Error('Rename the conflicting asset before downloading.')
  return output
}

/** Create missing parent directories only after approval, rechecking the session at every level. */
async function prepareFolders(root, relative, check) {
  const parts = localMediaPath(relative).split('/')
  for (let i = 1; i < parts.length; i++) {
    check()
    await ensureProjectDirectory(root, parts.slice(0, i).join('/'))
  }
}

/** Check available bytes before starting a transfer. Unknown sizes reserve the per-file maximum. */
async function checkSpace(root, files) {
  const { bavail, bsize } = await statfs(root, { bigint: true })
  const needed = files.reduce((sum, file) => sum + BigInt(file.size ?? limit), 0n)
  if (bavail * bsize < needed) throw Error('Not enough free space for these assets.')
}

module.exports = { captureSession, direction, localHash, copyPath, prepareFolders, checkSpace }
