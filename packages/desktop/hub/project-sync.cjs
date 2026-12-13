const { readFile } = require('node:fs/promises')
const { join, posix } = require('node:path')
const { writeAtomic, ensureProjectDirectory } = require('../project/files.cjs')
const { bounded } = require('./account.cjs')
const { assetPath, hash, installRemote, limit, readLocal, snapshot } = require('./sync-files.cjs')

/** Decode one bounded private API response. Errors never include local paths. */
async function json(response) {
  const bytes = await bounded(response, 4 * 1024 ** 2)
  const payload = bytes.length ? JSON.parse(bytes) : {}
  if (!response.ok) throw new Error(payload.message || 'Chorono Hub is unavailable.')
  return payload.data
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const id = value => typeof value === 'string' && uuid.test(value)
const body = (method, value) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
const resource = project => '/projects/' + project.id

/** Reconcile linked Editor projects against Hub. The persisted hash baseline and
 * dirty records are scoped to the account and never contain access tokens. */
function createProjectSync({ profile, account, projects, changed = () => {} }) {
  const indexFile = join(profile, 'chorono-hub-projects.json')
  const records = new Map()
  const operations = new Map()
  const baselines = new Map()
  const waiting = []
  const dirty = new Set()
  let active = 0

  /** Bound disk and network concurrency across all linked projects. */
  async function runNext(task) {
    if (active >= 2) await new Promise(resolve => waiting.push(resolve))
    else active++
    try { if (!stopped) return await task() }
    finally {
      if (waiting.length) waiting.shift()()
      else active--
    }
  }

  /** Coalesce filesystem bursts, including an edit during an active upload. */
  function queue(key) {
    if (stopped) return
    if (operations.has(key)) dirty.add(key)
    else void refresh(key).catch(() => {})
  }

  let stopped = false
  let timer
  let disk = Promise.resolve()
  const loaded = (async () => {
    try {
      const input = JSON.parse(await readFile(indexFile, 'utf8'))
      for (const record of Array.isArray(input) ? input.slice(0, 200) : []) {
        if (id(record.id) && /^[a-f0-9]{64}$/.test(record.key) && (id(record.owner) || record.owner === null)) {
          records.set(record.key, { ...record, moves: Array.isArray(record.moves) ? record.moves : [], hashes: new Map(Array.isArray(record.hashes) ? record.hashes : []) })
        }
      }
    } catch { /* The first launch has no synchronization index. */ }
  })()
  function persist() {
    const copy = JSON.stringify([...records.values()].map(({ hashes, status, ...item }) => ({ ...item, hashes: [...hashes] })))
    const operation = disk.then(() => writeAtomic(indexFile, copy))
    disk = operation.catch(() => {})
    return operation
  }
  function assertOwner(owner) {
    if (stopped || account.state().profile?.id !== owner) throw new Error('The account changed.')
  }
  /** Record a new native project without blocking local creation on the network. */
  async function track(project, owner = account.state().profile?.id ?? null) {
    await loaded
    if (!project || !id(project.id) || records.has(project.key) || records.size >= 200) return
    records.set(project.key, { key: project.key, id: project.id, owner, moves: [], hashes: new Map() })
    await persist()
    if (owner) void refresh(project.key).catch(() => {})
  }
  /** Bind projects created offline when the user explicitly signs in. */
  async function bindPending() {
    await loaded
    const owner = account.state().profile?.id
    if (!owner || stopped) return
    for (const record of records.values()) if (!record.owner) record.owner = owner
    await persist()
    wake()
  }
  /** Remember explicit native renames/moves before the next reconciliation. */
  async function relocate(key, operation) {
    await loaded
    const record = records.get(key)
    const source = operation?.source
    if (!record || !assetPath(source) || !['rename', 'move'].includes(operation.kind)) return
    const parent = operation.kind === 'rename' ? posix.dirname(source) : operation.destination
    const name = operation.kind === 'rename' ? operation.name : posix.basename(source)
    const target = parent + '/' + name
    if (!assetPath(target) || source === target) return
    record.moves.push({ source, parent, name, target })
    await persist()
    queue(key)
  }

  /** Return a picker-authorized path and confirm the UUID still matches. */
  async function context(key, record) {
    const card = (await projects.cards()).find(item => item.key === key && item.available)
    if (!card || (record && record.id !== card.id)) throw new Error('Open this project again before synchronizing.')
    return { card, root: await projects.revealProject(key) }
  }
  async function download(project, asset, owner) {
    const response = await account.request(resource(project) + '/assets/' + asset.id, {}, owner)
    if (!response.ok) { await response.body?.cancel(); throw new Error('Could not download the selected asset.') }
    const bytes = await bounded(response, limit)
    if (bytes.length !== asset.size || (asset.hash && hash(bytes) !== asset.hash)) throw new Error('The downloaded asset does not match Hub metadata.')
    return bytes
  }
  /** Download remote-only changes and send local-only changes. A divergent pair
   * stays in both places and is surfaced as a conflict, never overwritten. */
  async function reconcile(key, record) {
    const owner = record.owner
    assertOwner(owner)
    const { card, root } = await context(key, record)
    const prior = baselines.get(key)
    const local = await snapshot(root, prior?.files)
    const fingerprint = hash(JSON.stringify([local.directories, local.ignored,
      [...local.files].map(([name, info]) => [name, info.hash])]))
    const unchanged = prior && prior.fingerprint === fingerprint && !record.moves.length
    assertOwner(owner)
    const modes = local.directories.some(path => path.startsWith('game/')) ? ['2d', '3d', 'game'] : ['2d', '3d']
    const path = resource(record)
    const request = (suffix, options) => account.request(path + suffix, options, owner).then(json)
    let remote = await request(unchanged ? '?knownRevision=' + prior.revision : '', body('PUT', { name: card.name, modes }))
    assertOwner(owner)
    if (unchanged && remote.unchanged && remote.id === record.id && prior.revision === remote.revision) return null
    notify(key, { status: 'syncing' })
    baselines.delete(key)
    for (const move of [...record.moves]) {
      const recognized = remote.folders.some(folder => folder.path === move.source) ||
        remote.assets.some(asset => asset.path === move.source)
      if (recognized) {
        const folders = new Set(remote.folders.map(item => item.path))
        const missingParents = move.parent.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'))
          .filter(folder => assetPath(folder) && !folders.has(folder))
        if (missingParents.length) remote = await request('/folders', body('PATCH', { revision: remote.revision, folders: missingParents }))
        remote = await request('/items', body('PATCH', {
          revision: remote.revision, path: move.source, parent: move.parent, name: move.name,
        }))
        for (const [prior, hash] of [...record.hashes]) {
          if (prior === move.source || prior.startsWith(move.source + '/')) {
            record.hashes.delete(prior)
            record.hashes.set(move.target + prior.slice(move.source.length), hash)
          }
        }
      }
      record.moves.shift()
      await persist()
    }
    const remoteFolders = new Set(remote.folders.map(item => item.path))
    const missing = local.directories.filter(folder => !remoteFolders.has(folder))
    if (missing.length) remote = await request('/folders', body('PATCH', { revision: remote.revision, folders: missing }))
    for (const folder of remote.folders.map(item => item.path).filter(assetPath).sort((a, b) => a.length - b.length)) {
      assertOwner(owner)
      await ensureProjectDirectory(root, folder)
    }
    const remoteFiles = new Map(remote.assets.filter(asset => assetPath(asset.path) && id(asset.id)).map(item => [item.path, item]))
    const remoteIds = new Set([...remoteFiles.values()].map(asset => asset.id))
    const conflicts = []
    for (const relative of new Set([...local.files.keys(), ...remoteFiles.keys()])) {
      assertOwner(owner)
      const current = local.files.get(relative)?.hash
      const known = record.hashes.get(relative)
      const asset = remoteFiles.get(relative)
      if (!asset && known?.id && remoteIds.has(known.id)) continue
      if (!current && local.ignored.includes(relative)) { conflicts.push(relative); continue }
      const legacyBytes = asset && !asset.hash && known?.id !== asset.id ? await download(record, asset, owner) : undefined
      const incoming = asset?.hash || (legacyBytes ? hash(legacyBytes) : known?.id === asset?.id ? known?.hash : undefined)
      if (asset && current === incoming) record.hashes.set(relative, { hash: current, id: asset.id })
      else if (asset && (!current || (known?.hash && known.hash === current))) {
        const bytes = legacyBytes ?? await download(record, asset, owner)
        const checked = await installRemote(root, relative, bytes, current, incoming, () => assertOwner(owner))
        record.hashes.set(relative, { hash: checked, id: asset.id })
      } else if (current && (!asset || (known?.hash && known.hash === incoming))) {
        const bytes = await readLocal(root, relative, current)
        const query = new URLSearchParams({ path: relative, hash: current, base: incoming ?? '' })
        const result = await request('/assets?' + query, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes })
        record.hashes.set(relative, { hash: current, id: result.id })
      } else if (asset && current) conflicts.push(relative)
    }
    if (!conflicts.length && !record.moves.length && remoteFiles.size === local.files.size &&
        [...remoteFiles].every(([path, file]) => file.hash && file.hash === local.files.get(path)?.hash)) {
      if (baselines.size >= 32) baselines.delete(baselines.keys().next().value)
      baselines.set(key, { files: local.files, fingerprint, revision: remote.revision })
    }
    return { status: conflicts.length ? 'conflict' : 'synced', conflicts, ignored: local.ignored }
  }
  function notify(key, state) {
    const record = records.get(key)
    if (record) record.status = state
    changed(key, state)
    return state
  }
  /** Bind the requested account before waiting on either disk or a queue slot. */
  async function refresh(key, enroll = false) {
    const owner = account.state().profile?.id
    if (!owner) throw new Error('Sign in to synchronize this project.')
    await loaded
    assertOwner(owner)
    if (operations.has(key)) return operations.get(key)
    const request = runNext(async () => {
      assertOwner(owner)
      let record = records.get(key)
      if (!record && enroll) {
        const { card } = await context(key)
        assertOwner(owner)
        record = { key, id: card.id, owner, moves: [], hashes: new Map() }
        records.set(key, record)
        await persist()
      }
      if (!record || record.owner !== owner) throw new Error('This project is linked to a different account or is not synced yet.')
      let changed = true
      try {
        const state = await reconcile(key, record)
        changed = Boolean(state)
        return state ? notify(key, state) : record.status
      } catch (error) {
        baselines.delete(key)
        return notify(key, { status: 'pending', message: error.message })
      } finally { if (changed) await persist() }
    }).finally(() => {
      operations.delete(key)
      if (dirty.delete(key)) queue(key)
    })
    operations.set(key, request)
    return request
  }
  function wake() {
    if (stopped) return
    const owner = account.state().profile?.id
    if (!owner) return
    for (const record of records.values()) if (record.owner === owner) void refresh(record.key).catch(() => {})
  }
  /** Copy an owned remote asset or a verified example into an existing project. */
  async function importBytes(key, folder, filename, payload, owner) {
    if (!id(owner) || !assetPath(folder) || filename !== posix.basename(filename)) throw new Error('Choose a project asset folder.')
    const { root } = await context(key, records.get(key))
    const target = folder + '/' + filename
    await installRemote(root, target, payload, undefined, undefined, () => assertOwner(owner))
    await refresh(key, true)
    return target
  }
  return {
    track, bindPending, refresh, importBytes, download, relocate,
    queue,
    start() { timer ??= setInterval(wake, 30000); timer.unref() },
    stop() { stopped = true; clearInterval(timer) },
  }
}

module.exports = { createProjectSync, json }
