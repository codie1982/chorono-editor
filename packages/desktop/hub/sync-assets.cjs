const { posix } = require('node:path')
const { ensureProjectDirectory } = require('../project/files.cjs')
const { body, id } = require('./sync-api.cjs')
const { assetPath, hash, installRemote, readLocal } = require('./sync-files.cjs')

const canonical = path => path.normalize('NFC').toLowerCase()
const inside = (path, folder) => path === folder || path.startsWith(folder + '/')

/** Apply explicit native moves in order with a revision guard. Keep the source
 * history and carry it to the target even if Web removed the source offline.
 * Neither path may turn a removed file back into a new upload. */
async function applyMoves(record, remote, request, persist) {
  for (const move of [...record.moves]) {
    const previous = record.hashes.get(move.source)
    const recognized = remote.folders.some(folder => folder.path === move.source) ||
      remote.assets.some(asset => asset.path === move.source && (!previous?.id || asset.id === previous.id))
    if (recognized) {
      const folders = new Set(remote.folders.map(item => item.path))
      const parents = move.parent.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'))
        .filter(folder => assetPath(folder) && !folders.has(folder))
      if (parents.length) remote = await request('/folders', body('PATCH', { revision: remote.revision, folders: parents }))
      remote = await request('/items', body('PATCH', {
        revision: remote.revision, path: move.source, parent: move.parent, name: move.name,
      }))
    }
    for (const [source, known] of [...record.hashes]) {
      if (inside(source, move.source)) record.hashes.set(move.target + source.slice(move.source.length), known)
    }
    record.moves.shift()
    await persist()
  }
  return remote
}

/** Never rebuild the old tree after a Web folder move. The Server filters
 * removed paths too, including links created before folder history existed. */
async function syncFolders(record, remote, local, root, request, check) {
  const present = new Set(remote.folders.map(item => item.path))
  const history = new Set(record.folders ?? [])
  const missing = local.directories.filter(folder => !present.has(folder) &&
    !folder.split('/').some((_, i, parts) => {
      const parent = parts.slice(0, i + 1).join('/')
      return !present.has(parent) && history.has(canonical(parent))
    }))
  if (missing.length) remote = await request('/folders', body('PATCH', { revision: remote.revision, folders: missing }))
  const directories = new Set(local.directories)
  for (const folder of remote.folders.filter(item => assetPath(item.path)).sort((a, b) => a.path.length - b.path.length)) {
    if (!folder.system) history.add(canonical(folder.path))
    if (!directories.has(folder.path)) {
      check()
      await ensureProjectDirectory(root, folder.path)
      directories.add(folder.path)
    }
  }
  record.folders = [...history]
  local.directories = [...directories]
  return remote
}

/**
 * Check a whole group before transferring any of its files. Never treat a
 * projected reduction as available until the server confirms the replacement.
 */
function blockedBatch(quota, items, remote) {
  const block = message => ({ ...quota, message })
  if (!quota.limitBytes) return block('Cloud uploads are disabled for this account.')
  if (items.some(item => item.file.size > quota.fileBytes)) return block('A file exceeds the Hub upload limit.')
  const growth = items.reduce((total, item) => total + item.growth, 0)
  const limit = Math.min(remote?.storageLimit ?? quota.projectBytes, quota.projectBytes)
  if ((remote?.byteCount ?? 0) + growth > limit) return block('This project has reached its storage limit.')
  if (growth > 0 && growth > quota.free) return block('Not enough cloud storage. Free up space to resume syncing.')
}

/** Hold the batch synchronously across both queue slots. Release unused space
 * if Hub reports a removed path. Other failures are rechecked on a fresh poll. */
async function uploadBatch(context, items, localOnly, quota) {
  if (!items.length) return
  const blocked = blockedBatch(quota, items, context.remote)
  if (blocked) return blocked
  for (const item of items) quota.free -= Math.max(0, item.growth)
  for (const item of items) {
    try {
      await upload(context, item)
      if (item.growth < 0) quota.free -= item.growth
    } catch (error) {
      if (error.status !== 409 || !error.message.startsWith('This path was removed in the cloud.')) throw error
      quota.free += Math.max(0, item.growth)
      context.record.hashes.set(item.path, { removed: true })
      localOnly.push(item.path)
    }
  }
}

/** Only publish a replacement against its verified base hash and revision. */
async function upload({ record, root, remote, request, check }, { path, file, base, growth }) {
  check()
  const bytes = await readLocal(root, path, file.hash)
  const query = new URLSearchParams({ path, hash: file.hash, base, revision: remote.revision })
  const result = await request('/assets?' + query, {
    method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes,
  })
  if (!id(result.id) || result.hash !== file.hash || result.path !== path || result.size !== file.size) {
    throw new Error('Hub did not confirm the uploaded file.')
  }
  record.hashes.set(path, { hash: file.hash, id: result.id })
  remote.revision++
  remote.byteCount += growth
}

/** Reconcile an authoritative Hub listing with a local snapshot. A missing
 * previously linked path is local-only. Keep its history across restarts.
 * Downloads and conflicts are handled before uploads so a full account can
 * still receive changes. Updates to local.files describe verified disk writes. */
async function syncAssets(context, local, download) {
  const { record, root, remote, check } = context
  const files = new Map(remote.assets.filter(item => assetPath(item.path) && id(item.id)).map(item => [item.path, item]))
  const folders = new Set(remote.folders.map(item => item.path))
  const history = new Set([...record.hashes.keys()].map(canonical))
  const conflicts = [], localOnly = [], uploads = []
  for (const path of new Set([...local.files.keys(), ...files.keys()])) {
    check()
    const file = local.files.get(path)
    const known = record.hashes.get(path)
    const asset = files.get(path)
    if (!asset && (history.has(canonical(path)) || !folders.has(posix.dirname(path)))) {
      localOnly.push(path)
      continue
    }
    if (asset && !known) record.hashes.set(path, { id: asset.id })
    if (!file && local.ignored.includes(path)) { conflicts.push(path); continue }
    const sameId = asset && known?.id === asset.id
    const cached = asset?.hash || (sameId && known.hash)
    const legacy = asset && !cached ? await download(record, asset, record.owner) : undefined
    const incoming = cached || (legacy && hash(legacy))
    if (asset && file?.hash === incoming) record.hashes.set(path, { hash: incoming, id: asset.id })
    else if (asset && (!file || known?.hash === file.hash)) {
      const bytes = legacy ?? await download(record, asset, record.owner)
      const checked = await installRemote(root, path, bytes, file?.hash, incoming, check)
      record.hashes.set(path, { hash: checked, id: asset.id })
      local.files.set(path, { hash: checked, size: bytes.length })
    } else if (!asset || (sameId && known.hash === incoming)) {
      uploads.push({ path, file, asset, base: incoming ?? '', growth: file.size - (asset?.size ?? 0) })
    } else conflicts.push(path)
  }
  let blocked
  if (uploads.length) {
    const quota = await context.allowance()
    check()
    // Downloads and space-releasing changes remain possible on a full account.
    const reductions = uploads.filter(item => item.growth < 0)
    const additions = uploads.filter(item => item.growth >= 0)
    blocked = await uploadBatch(context, reductions, localOnly, quota)
    if (!blocked) blocked = await uploadBatch(context, additions, localOnly, quota)
  }
  const status = blocked ? 'pending' : conflicts.length ? 'conflict' : 'synced'
  return { blocked, state: { status, message: blocked?.message, conflicts, localOnly, ignored: local.ignored } }
}

module.exports = { applyMoves, blockedBatch, syncFolders, syncAssets }
