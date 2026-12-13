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

/** Charge only the growth of each replacement against available capacity.
 * Reserve synchronously before the next await across both queue slots. The
 * Server fences concurrent Web edits with both the base hash and revision. */
async function upload({ record, root, remote, request, allowance, check }, { path, file, asset, base }) {
  const quota = await allowance()
  const delta = file.size - (asset?.size ?? 0)
  const limit = Math.min(remote.storageLimit, quota.projectBytes)
  check()
  // Capture the decision now. Another queue slot can free space before this
  // project finishes scanning its remaining uploads.
  const block = message => ({ message, ...quota })
  if (file.size > quota.fileBytes) return block('This file exceeds the Hub upload limit.')
  if (remote.byteCount + delta > limit) return block('This project has reached its storage limit.')
  if (delta > 0 && delta > quota.free) return block('Not enough cloud storage. Free up space to resume syncing.')
  if (delta > 0) quota.free -= delta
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
  remote.byteCount += delta
  if (delta < 0) quota.free -= delta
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
  // Reclaim space first, then fit smaller additions even if a larger one cannot fit.
  for (const item of uploads.sort((a, b) => a.growth - b.growth)) {
    try {
      const reason = await upload(context, item)
      if (reason && (!blocked || reason.free < blocked.free)) blocked = reason
    } catch (error) {
      // Older links without a baseline learn about removed paths from the
      // specific Hub rejection. A generic 409 must retry with fresh metadata.
      if (error.status !== 409 || !error.message.startsWith('This path was removed in the cloud.')) throw error
      record.hashes.set(item.path, { removed: true })
      localOnly.push(item.path)
    }
  }
  const status = blocked ? 'pending' : conflicts.length ? 'conflict' : 'synced'
  return { blocked, state: { status, message: blocked?.message, conflicts, localOnly, ignored: local.ignored } }
}

module.exports = { applyMoves, syncFolders, syncAssets }
