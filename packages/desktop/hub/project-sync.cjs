const { readFile } = require('node:fs/promises')
const { join, posix } = require('node:path')
const { writeAtomic } = require('../project/files.cjs')
const { captureSession, localHash, prepareFolders } = require('./transfer-files.cjs')
const { scanScenes } = require('./scene-modes.cjs')
const { bounded } = require('./account.cjs')
const { body, id, json, resource, revisions, storage } = require('./sync-api.cjs')
const { applyMoves, blockedBatch, syncFolders, syncAssets } = require('./sync-assets.cjs')
const { assetPath, hash, installRemote, limit, snapshot } = require('./sync-files.cjs')

/** Ignore enumeration order when comparing a scan with a completed sync. */
function fingerprint(local) {
  return hash(JSON.stringify([local.scenes.modes, local.directories.slice().sort(), local.ignored.slice().sort(),
    [...local.files.keys()].sort().map(path => [path, local.files.get(path).hash])]))
}

const deleted = { status: 'deleted', message: 'This project was deleted from Hub. Your local copy is safe.' }

/** Reconcile linked Editor projects against Hub. The persisted hash baseline and
 * dirty records are scoped to the account and never contain access tokens. */
function createProjectSync({ profile, account, projects, changed = () => {} }) {
  const indexFile = join(profile, 'chorono-hub-projects.json')
  const records = new Map()
  const operations = new Map()
  const baselines = new Map()
  const allowances = new Map()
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
      else if (--active === 0) allowances.clear()
    }
  }

  /** Coalesce filesystem bursts, including an edit during an active upload. */
  function queue(key) {
    if (stopped || records.get(key)?.deleted) return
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
  /** Serialize complete snapshots so interrupted work can resume after restart. */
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
    const { check, owner } = captureSession(account)
    await loaded
    check()
    if (stopped) return
    const pending = [...records.values()].filter(record => !record.owner)
    for (const record of pending) record.owner = owner
    if (pending.length) await persist()
    return wake()
  }
  /** Remember explicit native renames/moves before the next reconciliation. */
  async function relocate(key, operation) {
    await loaded
    const record = records.get(key)
    const source = operation?.source
    if (!record || record.deleted || !assetPath(source) || !['rename', 'move'].includes(operation.kind)) return
    const parent = operation.kind === 'rename' ? posix.dirname(source) : operation.destination
    const name = operation.kind === 'rename' ? operation.name : posix.basename(source)
    const target = parent + '/' + name
    if (!assetPath(target) || source === target) return
    record.moves.push({ source, parent, name, target })
    await persist()
    queue(key)
  }

  /** Return a picker-authorized path and confirm the UUID still matches. */
  async function context(key, record, cards) {
    const card = (cards ?? await projects.cards()).find(item => item.key === key && item.available)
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
  /** Keep terminal project deletions in the owner-scoped index. Only a new
   * native UUID can enroll again. No local project data is deleted. */
  function markDeleted(record) {
    record.deleted = true
    record.moves = []
    record.hashes.clear()
    delete record.folders
    baselines.delete(record.key)
    return deleted
  }

  /** A poll shares one revision request and a lazy card listing. Manual and
   * filesystem refreshes use the same guards even outside the polling loop. */
  async function reconcile(record, cycle, check) {
    const { key, owner } = record
    check()
    cycle ??= { links: [record] }
    cycle.revisions ??= revisions(account, owner, cycle.links)
    const summary = (await cycle.revisions).get(record.id)
    check()
    if (summary.status === 'deleted') return markDeleted(record)
    const first = summary.status === 'missing'
    if (first && (record.revision || record.hashes.size)) {
      throw new Error('Hub could not find this linked project. Your local copy is safe.')
    }
    cycle.cards ??= projects.cards()
    const { card, root } = await context(key, record, await cycle.cards)
    const allowance = () => {
      check()
      if (!allowances.has(owner)) allowances.set(owner, storage(account, owner))
      return allowances.get(owner)
    }
    const prior = baselines.get(key)
    const local = await snapshot(root, prior?.files)
    if (local.ignored.length) {
      check()
      baselines.delete(key)
      return { status: 'pending', ignored: local.ignored,
        message: 'Check file sizes and media integrity. No files were uploaded. Keep a copy of the full project folder.' }
    }
    local.scenes = await scanScenes(root, prior?.scenes)
    check()
    if (prior && summary.revision === prior.revision && !record.moves.length && prior.fingerprint === fingerprint(local)) {
      prior.files = local.files
      prior.scenes = local.scenes
      if (!prior.blocked) return null
      const quota = await allowance()
      check()
      if (quota.free === prior.blocked.free && quota.limitBytes === prior.blocked.limitBytes &&
          quota.fileBytes === prior.blocked.fileBytes &&
          quota.projectBytes === prior.blocked.projectBytes) return null
    }
    notify(key, { status: 'syncing' })
    baselines.delete(key)
    // Avoid creating a cloud project for an initial upload that cannot fit.
    if (first && local.files.size) {
      const quota = await allowance()
      check()
      const items = Array.from(local.files.values(), file => ({ file, growth: file.size }))
      const blocked = blockedBatch(quota, items)
      if (blocked) {
        remember(record, local, summary, blocked)
        return { status: 'pending', message: blocked.message }
      }
    }
    const request = async (suffix, options) => {
      check()
      const result = await account.request(resource(record) + suffix, options, owner).then(json)
      check()
      return result
    }
    const sceneModes = local.scenes.modes
    const modes = local.directories.some(path => path.startsWith('game/')) ? [...sceneModes, 'game'] : sceneModes
    const registration = { name: card.name, modes, sceneModes }
    const readRemote = async options => {
      const remote = await request('', options)
      if (remote.id !== record.id || !Number.isSafeInteger(remote.revision) || remote.revision < 1 ||
          !Number.isSafeInteger(remote.byteCount) || remote.byteCount < 0 || !Number.isSafeInteger(remote.storageLimit) ||
          !Array.isArray(remote.assets) || !Array.isArray(remote.folders)) throw new Error('Invalid Hub project response.')
      if (remote.sceneModes !== undefined && !Array.isArray(remote.sceneModes)) throw new Error('Invalid Hub scene modes.')
      return remote
    }
    let remote = await readRemote(first ? body('PUT', registration) : {})
    // Publish a local change once. A second linked folder with an older saved
    // workspace must not continuously revert another device's classification.
    const signature = sceneModes.join(',')
    if (!first && (!Array.isArray(remote.sceneModes) || record.sceneSignature !== signature) &&
        remote.sceneModes?.join(',') !== signature) {
      remote = await readRemote(body('PUT', { ...registration, sceneRevision: remote.revision }))
      if (remote.sceneModes?.join(',') !== signature) throw new Error('The saved scene types did not synchronize.')
    }
    if (remote.sceneModes?.join(',') === signature) record.sceneSignature = signature
    record.revision = remote.revision
    remote = await applyMoves(record, remote, request, persist)
    remote = await syncFolders(record, remote, local, request)
    const { state, blocked } = await syncAssets({ record, root, remote, request, allowance, check }, local)
    check()
    record.revision = remote.revision
    remember(record, local, remote, blocked)
    return state
  }

  /** Cache both pending registrations and known projects without persisting
   * a balance. The next poll still reads Hub before retrying a blocked batch. */
  function remember(record, local, remote, blocked) {
    const { key } = record
    if (!record.moves.length) {
      if (baselines.size >= 40) baselines.delete(baselines.keys().next().value)
      baselines.set(key, { files: local.files, scenes: local.scenes, fingerprint: fingerprint(local), revision: remote.revision, blocked })
    }
  }

  function notify(key, state) {
    const record = records.get(key)
    if (record) record.status = state
    changed(key, state)
    return state
  }
  /** Bind the requested account before waiting on either disk or a queue slot. */
  async function refresh(key, enroll = false, cycle) {
    const owner = account.state().profile?.id
    if (!owner) throw new Error('Sign in to synchronize this project.')
    const session = captureSession(account, owner)
    const check = () => { session.check(); assertOwner(owner) }
    await loaded
    check()
    if (records.get(key)?.owner && records.get(key).owner !== owner) throw Error('This project is linked to a different account.')
    if (operations.has(key)) {
      const state = await operations.get(key)
      check()
      if (records.get(key)?.owner !== owner) throw new Error('This project is linked to a different account.')
      return state
    }
    const request = runNext(async () => {
      check()
      let record = records.get(key)
      if (!record && enroll) {
        if (records.size >= 200) throw new Error('The Hub project link limit has been reached.')
        const { card } = await context(key)
        check()
        record = { key, id: card.id, owner, moves: [], hashes: new Map() }
        records.set(key, record)
        await persist()
      }
      if (!record || record.owner !== owner) throw new Error('This project is linked to a different account or is not synced yet.')
      if (record.deleted) return deleted
      let changed = true
      try {
        const state = await reconcile(record, cycle, check)
        check()
        changed = Boolean(state)
        return state ? notify(key, state) : record.status
      } catch (error) {
        changed = record.status?.status === 'syncing' || error.status === 410
        baselines.delete(key)
        check()
        if (error.status === 410) return notify(key, markDeleted(record))
        if (record.status?.status === 'pending' && record.status.message === error.message) return record.status
        return notify(key, { status: 'pending', message: error.message })
      } finally { if (changed) await persist() }
    }).finally(() => {
      operations.delete(key)
      if (dirty.delete(key)) queue(key)
    })
    operations.set(key, request)
    return request
  }
  /** Poll each owner's idle links together. Busy keys already have a scheduled
   * operation and a dirty bit for edits that arrive while it runs. */
  function wake() {
    const owner = account.state().profile?.id
    if (stopped || !owner) return
    const links = [...records.values()].filter(record =>
      record.owner === owner && !record.deleted && !operations.has(record.key))
    if (!links.length) return
    const cycle = { links }
    return Promise.allSettled(links.map(record => refresh(record.key, false, cycle)))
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
      return [...records.values()].filter(item => item.owner === owner && !item.deleted).map(({ key, id }) => ({ key, id }))
    },
    /** Open a verified local destination without enrolling it for uploads. */
    async destination(key, owner) {
      await loaded
      assertOwner(owner)
      const record = records.get(key)
      if (record?.owner && record.owner !== owner) throw Error('Choose a project linked to your account.')
      const target = await context(key, record)
      assertOwner(owner)
      return { ...target, record: record?.owner === owner && !record.deleted ? record : undefined }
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
