const { randomUUID } = require('node:crypto')
const { posix } = require('node:path')
const { realpath, stat } = require('node:fs/promises')
const { assetPath, installRemote, limit, snapshot } = require('./sync-files.cjs')
const { captureSession, checkSpace, copyPath, direction, localHash, prepareFolders } = require('./transfer-files.cjs')
const { id, json } = require('./project-sync.cjs')
const { searchHub } = require('./search.cjs')
const { createTransferProgress } = require('./transfer-progress.cjs')

/** Read the complete project tree. An approved transfer can also cancel the
 * metadata recheck before any body is requested. Discovery uses only a timeout. */
async function projectMetadata(account, session, projectId, signal) {
  if (!id(projectId)) throw Error('Choose a Hub project.')
  session.check()
  const timeout = AbortSignal.timeout(15000)
  const project = await account.request('/projects/' + projectId,
    { cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout }, session.owner).then(json)
  session.check()
  if (project?.id !== projectId || !Number.isSafeInteger(project.revision) || !Array.isArray(project.assets) ||
      project.assets.length > 2500 || new Set(project.assets.map(file => file.id)).size !== project.assets.length)
    throw Error('Could not verify the Hub project.')
  return project
}

/** Never interpret malformed sizes as zero. A missing size is explicitly labeled. */
function fileInfo(asset) {
  if (!id(asset.id) || !assetPath(asset.path) || (asset.hash && !/^[a-f0-9]{64}$/.test(asset.hash)) ||
      (asset.size != null && (!Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > limit)))
    throw Error('Unsupported asset path, checksum or file size.')
  return { id: asset.id, path: asset.path, size: asset.size ?? null, hash: asset.hash || undefined }
}

/** List projects with missing or divergent assets without enrolling, writing or
 * downloading anything. Only linked projects need a local inventory. */
async function discoverDownloads(account, sync, owner, destinations = new Map()) {
  const session = captureSession(account, owner)
  const linked = await sync.linked(owner)
  const result = new Map()
  for (let page = 1; ; page++) {
    session.check()
    const { projects } = await searchHub(account, owner, 'projects', { sort: 'updated', direction: 'desc' }, page)
    session.check()
    if (!projects) throw Error('Could not finish checking Hub assets.')
    for (const row of projects.items) {
      if (!row.assetCount || result.has(row.projectId)) continue
      const link = linked.find(item => item.id === row.projectId)
      let count = row.assetCount, bytes = row.size, unknown = 0, key
      const copy = destinations.get(row.projectId)
      if (link || copy) {
        const local = link ? await sync.destination(link.key, owner).catch(() => null) : copy
        if (local) {
          key = link?.key ?? copy?.key
          const remote = await projectMetadata(account, session, row.projectId)
          const inventory = link ? await snapshot(local.root) : undefined
          count = bytes = 0
          for (const asset of remote.assets) {
            const current = inventory ? inventory.files.get(asset.path)?.hash : await localHash(local.root, asset.path)
            const action = direction(asset, current, local.record?.hashes.get(asset.path))
            if (action === 'same' || action === 'upload') continue
            if (action === 'conflict' && asset.hash && await localHash(local.root, copyPath(asset.path, asset)) === asset.hash) continue
            count++
            if (Number.isSafeInteger(asset.size) && asset.size > 0) bytes += asset.size
            else unknown++
          }
        }
      }
      if (count) result.set(row.projectId, { projectId: row.projectId, name: row.name, key, count, bytes, unknown })
    }
    if (!projects.more) break
  }
  session.check()
  return [...result.values()]
}

/** One-shot plans live only in Electron main. Renderer arguments can select
 * reviewed IDs, never invent a source URL, destination path or overwrite policy. */
function createDownloads({ account, sync, chooseFolder, progress = () => {}, changed = () => {}, space = checkSpace }) {
  const plans = new Map()
  const active = new Map()
  const transfers = createTransferProgress(account, progress)
  // Remember one-way copy locations for this login only. Never enroll them for uploads.
  const destinations = new Map()

  /** Resolve either a project card or a native directory selected for a one-way copy. */
  async function destination(session, key) {
    if (key) return sync.destination(key, session.owner)
    const picked = await chooseFolder()
    session.check()
    if (!picked) return null
    const root = await realpath(picked)
    if (!(await stat(root)).isDirectory()) throw Error('Choose a local folder.')
    return { root }
  }

  /** Make a read-only inventory. A request for one asset is an explicit copy
   * into a chosen project subfolder, never permission to replace local edits. */
  async function review(owner, projectId, key, single) {
    const session = captureSession(account, owner)
    if (!id(projectId) || (single && (!id(single.id) || !assetPath(single.folder) || !key)))
      throw Error('Select a project and asset folder.')
    const target = await destination(session, key)
    if (!target) return null
    const { root, record } = target
    const project = await projectMetadata(account, session, projectId)
    if (single?.revision !== undefined && (!Number.isSafeInteger(single.revision) || single.revision !== project.revision))
      throw Error('The project changed. Refresh the search before importing.')
    const linked = !single && record?.id === projectId ? record : undefined
    const assets = single ? project.assets.filter(asset => asset.id === single.id) : project.assets
    if (single && !assets.length) throw Error('The file is no longer available.')
    const files = []
    const paths = new Set()
    for (const asset of assets) {
      const info = fileInfo(asset)
      const relative = single ? single.folder + '/' + posix.basename(info.path) : info.path
      const current = await localHash(root, relative)
      const action = direction(info, current, linked?.hashes.get(relative))
      if (action === 'same' || action === 'upload') continue
      const copy = action === 'conflict' || action === 'unverified'
      const path = copy ? copyPath(relative, info) : relative
      if (copy) {
        const existing = await localHash(root, path)
        if (existing && existing === info.hash) continue
        if (existing) throw Error('The Hub copy already exists. Choose another destination.')
      }
      if (paths.has(path.toLowerCase())) throw Error('Two assets share the same destination.')
      paths.add(path.toLowerCase())
      files.push({ info, path, action, expected: copy ? undefined : current })
    }
    session.check()
    const token = randomUUID()
    if (plans.size >= 16) plans.delete(plans.keys().next().value)
    if (files.length) plans.set(token, { session, key, root, linked, single, projectId, name: project.name, revision: project.revision,
      expires: Date.now() + 300000, files })
    return { token, name: project.name, destination: root, files: files.map(({ info, path, action }) =>
      ({ id: info.id, size: info.size, path, action })) }
  }

  /** Revalidate one account, project revision, target and selection. A cancelled
   * or failed run leaves only fully verified files. Retrying requires a new diff. */
  async function approve(token, selection) {
    const plan = plans.get(token)
    plans.delete(token)
    if (!plan || plan.expires <= Date.now()) throw Error('Review these downloads again.')
    const { session, key, projectId, root, linked, revision, single } = plan
    session.check()
    if (!Array.isArray(selection) || !selection.length || selection.length > plan.files.length ||
        new Set(selection).size !== selection.length) throw Error('Choose files to download.')
    const chosen = new Set(selection)
    const files = plan.files.filter(file => chosen.has(file.info.id))
    if (files.length !== chosen.size) throw Error('Unreviewed download.')
    if ([...active.values()].some(run => run.root === root)) throw Error('A download is already running for this folder.')
    const controller = new AbortController()
    active.set(token, { controller, root, session })
    const transfer = transfers.begin(token, plan, files)
    const check = () => { session.check(); controller.signal.throwIfAborted() }
    let bytes = 0, count = 0
    try {
      const project = await projectMetadata(account, session, projectId, controller.signal)
      check()
      if (project.revision !== revision || files.some(({ info }) => {
        const current = project.assets.find(asset => asset.id === info.id)
        return !current || JSON.stringify(fileInfo(current)) !== JSON.stringify(info)
      })) throw Error('The Hub project changed. Review downloads again.')
      if (key && (await sync.destination(key, session.owner)).root !== root) throw Error('The project folder changed.')
      await space(root, files.map(file => file.info))
      for (const { info, path, expected, action } of files) {
        if (await localHash(root, path) !== expected) throw Error('A local file changed. Review downloads again.')
        check()
        transfer.start(path)
        const payload = await sync.download(project, info, session.owner,
          AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]), transfer.receive)
        check()
        await prepareFolders(root, path, check)
        const digest = await installRemote(root, path, payload, expected, info.hash, check)
        if (action === 'missing' || action === 'update') await sync.received(linked, info, digest, check)
        check()
        if (!single && !linked) destinations.set(projectId, { session, key, root })
        bytes += payload.length
        count++
        transfer.saved(count, bytes)
      }
      transfer.finish('completed')
      return { count, bytes }
    } catch (error) {
      transfer.finish(controller.signal.aborted ? 'cancelled' : 'failed')
      throw error
    } finally {
      active.delete(token)
      if (count) changed()
    }
  }

  /** Erase a deferred choice, or abort an in-flight request and publication. */
  function cancel(token) {
    plans.delete(token)
    active.get(token)?.controller.abort(Error('Download cancelled.'))
  }

  /** Discard all records on shutdown or only those of a superseded login. */
  function invalidate(all = false) {
    transfers.invalidate(all)
    for (const [projectId, copy] of destinations) {
      try { copy.session.check(); if (!all) continue } catch { /* Session ended. */ }
      destinations.delete(projectId)
    }
    for (const [token, run] of [...plans, ...active]) {
      try { run.session.check(); if (!all) continue } catch { /* Session ended. */ }
      cancel(token)
    }
  }
  return { review, approve, cancel, invalidate, list: transfers.list, dismiss: transfers.dismiss, discover: owner => {
    invalidate()
    return discoverDownloads(account, sync, owner, destinations)
  } }
}

module.exports = { createDownloads, projectMetadata, discoverDownloads }
