const { readFile } = require('node:fs/promises')
const { join, posix } = require('node:path')
const { writeAtomic } = require('../project/files.cjs')
const { scanScenes } = require('./scene-modes.cjs')
const { bounded } = require('./account.cjs')
const { captureSession, direction, localHash, prepareFolders } = require('./transfer-files.cjs')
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
    const { owner, check } = captureSession(account)
    await loaded
    check()
    if (stopped) return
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
  /** Read one approved asset, optionally reporting decoded bytes for this
   * file. Only the returned buffer has passed the session and content checks. */
  async function download(project, asset, owner, signal, onBytes) {
    const { check } = captureSession(account, owner)
    const response = await account.request(resource(project) + '/assets/' + asset.id, { signal }, owner)
    if (!response.ok) { await response.body?.cancel(); throw new Error('Could not download the selected asset.') }
    const bytes = await bounded(response, limit, onBytes)
    check()
    if (!bytes.length || (asset.size != null && bytes.length !== asset.size) || (asset.hash && hash(bytes) !== asset.hash)) throw new Error('The downloaded asset does not match Hub metadata.')
    return bytes
  }
  /** Background synchronization can upload existing local changes. It only
   * reports incoming files, even for legacy projects without content hashes. */
  async function reconcile(key, record, check) {
    const owner = record.owner
    assertOwner(owner)
    const { card, root } = await context(key, record)
    const prior = baselines.get(key)
    const local = await snapshot(root, prior?.files)
    const scenes = await scanScenes(root, prior?.scenes).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    const fingerprint = hash(JSON.stringify([scenes?.modes, local.directories, local.ignored,
      [...local.files].map(([name, info]) => [name, info.hash])]))
    const unchanged = prior && prior.fingerprint === fingerprint && !record.moves.length
    assertOwner(owner)
    const modes = local.directories.some(path => path.startsWith('game/')) ? ['2d', '3d', 'game'] : ['2d', '3d']
    const path = resource(record)
    const request = async (suffix, options) => {
      check()
      const data = await account.request(path + suffix, options, owner).then(json)
      check()
      return data
    }
    let remote = await request(unchanged ? '?knownRevision=' + prior.revision : '', body('PUT', { name: card.name, modes, ...(scenes && { sceneModes: scenes.modes }) }))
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
    const remoteFiles = new Map(remote.assets.filter(asset => assetPath(asset.path) && id(asset.id)).map(item => [item.path, item]))
    const remoteIds = new Set([...remoteFiles.values()].map(asset => asset.id))
    const conflicts = []
    let downloads = 0, bytesPending = 0, unknown = 0
    for (const relative of new Set([...local.files.keys(), ...remoteFiles.keys()])) {
      assertOwner(owner)
      const current = local.files.get(relative)?.hash
      const known = record.hashes.get(relative)
      const asset = remoteFiles.get(relative)
      if (!asset && known?.id && remoteIds.has(known.id)) continue
      if (!current && local.ignored.includes(relative)) { conflicts.push(relative); continue }
      const action = direction(asset, current, known)
      if (action === 'same' && asset) record.hashes.set(relative, { hash: current, id: asset.id })
      else if (action === 'upload') {
        const bytes = await readLocal(root, relative, current)
        const incoming = asset?.hash || (asset && known?.hash)
        const query = new URLSearchParams({ path: relative, hash: current, base: incoming ?? '' })
        const result = await request('/assets?' + query, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes })
        record.hashes.set(relative, { hash: current, id: result.id })
      } else if (asset) {
        if (action === 'conflict' || action === 'unverified') conflicts.push(relative)
        downloads++
        if (Number.isSafeInteger(asset.size) && asset.size > 0) bytesPending += asset.size
        else unknown++
      }
    }
    if (!conflicts.length && !record.moves.length && remoteFiles.size === local.files.size &&
        [...remoteFiles].every(([path, file]) => file.hash && file.hash === local.files.get(path)?.hash)) {
      if (baselines.size >= 32) baselines.delete(baselines.keys().next().value)
      baselines.set(key, { scenes, files: local.files, fingerprint, revision: remote.revision })
    }
    return { status: downloads ? 'review' : conflicts.length ? 'conflict' : 'synced', conflicts, ignored: local.ignored,
      downloads, bytesPending, unknown, projectId: record.id }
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
    const session = captureSession(account, owner)
    const check = () => { session.check(); assertOwner(owner) }
    await loaded
    check()
    if (records.get(key)?.owner && records.get(key).owner !== owner) throw Error('This project is linked to a different account.')
    if (operations.has(key)) {
      const existing = await operations.get(key)
      check()
      return existing
    }
    const request = runNext(async () => {
      check()
      let record = records.get(key)
      if (!record && enroll) {
        const { card } = await context(key)
        check()
        record = { key, id: card.id, owner, moves: [], hashes: new Map() }
        records.set(key, record)
        await persist()
      }
      if (!record || record.owner !== owner) throw new Error('This project is linked to a different account or is not synced yet.')
      let changed = true
      try {
        const state = await reconcile(key, record, check)
        check()
        changed = Boolean(state)
        return state ? notify(key, state) : record.status
      } catch (error) {
        baselines.delete(key)
        check()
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
  /** Install an approved library document without enrolling a local folder
   * or replacing a user edit. Repeated imports of the same bytes are idempotent. */
  async function importBytes(key, folder, filename, payload, owner, example = false) {
    const { check } = captureSession(account, owner)
    const target = folder + '/' + filename
    if (!id(owner) || !assetPath(folder) || !assetPath(target) || filename !== posix.basename(filename))
      throw Error('Choose a project asset folder.')
    await loaded
    const record = records.get(key)
    if (record?.owner && record.owner !== owner) throw Error('This project belongs to a different account.')
    const { root } = await context(key, record)
    const existing = await localHash(root, target)
    check()
    if (example && existing === hash(payload)) return target
    if (existing) throw Error('The local example has changed. Keep it or rename it before importing again.')
    await prepareFolders(root, target, check)
    await installRemote(root, target, payload, undefined, undefined, check)
    if (record?.owner === owner) queue(key)
    return target
  }
  return {
    /** Return only local keys already linked to this verified owner. A
     * dashboard read must not bind pending projects or trigger a sync. */
    async linked(owner) {
      await loaded
      assertOwner(owner)
      return [...records.values()].filter(item => item.owner === owner).map(({ key, id }) => ({ key, id }))
    },
    /** Open a verified local destination without enrolling it for uploads. */
    async destination(key, owner) {
      await loaded
      assertOwner(owner)
      const record = records.get(key)
      if (record?.owner && record.owner !== owner) throw Error('Choose a project linked to your account.')
      const target = await context(key, record)
      assertOwner(owner)
      return { ...target, record: record?.owner === owner ? record : undefined }
    },
    /** Only remember a verified original path in its own linked project. */
    async received(record, asset, digest, check) {
      check()
      if (record && records.get(record.key) === record) {
        record.hashes.set(asset.path, { hash: digest, id: asset.id })
        baselines.delete(record.key)
        await persist()
      }
    },
    track, bindPending, refresh, importBytes, download, relocate,
    queue,
    start() { timer ??= setInterval(wake, 30000); timer.unref() },
    stop() { stopped = true; clearInterval(timer) },
  }
}

module.exports = { createProjectSync, json, id }
