const { json, id } = require('./project-sync.cjs')
const { searchHub } = require('./search.cjs')
const { selection } = require('../examples/protocol.cjs')

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null

/** Verify quota fields in bytes. Reserved bytes affect free space only. */
function storage(data) {
  const { usedBytes, reservedBytes, availableBytes, limitBytes } = data?.storage ?? {}
  if ([usedBytes, reservedBytes, availableBytes, limitBytes].some(value => count(value) === null) ||
      availableBytes !== Math.max(0, limitBytes - usedBytes - reservedBytes)) return null
  return { usedBytes, reservedBytes, availableBytes, limitBytes }
}

/** Project the three visible cards. Reject inconsistent server totals. */
function library(data) {
  if (!Array.isArray(data?.items) || typeof data.more !== 'boolean') return null
  const items = data.items.slice(0, 3).map(row => {
    if (typeof row.title !== 'string' || row.projectId && !id(row.projectId)) throw Error('Invalid library record')
    return { ...selection(row), title: row.title, projectId: row.projectId, importable: row.importable === true }
  })
  const total = count(data.total)
  return { items, total: total !== null && total >= data.items.length && data.more === (total > data.items.length) ? total : null }
}

/** Older servers omit totals. Count only a complete unfiltered traversal
 * within the overview deadline. A repeated ID, interrupted read or owner
 * change invalidates the count. Never expose a page subtotal as a total. */
async function completeCount(first, next, identify, check) {
  const seen = new Set()
  let page = first
  for (let index = 1; ; index++) {
    check()
    if (!Array.isArray(page?.items) || typeof page.more !== 'boolean' ||
        (index > 1 || page.more) && !page.items.length) throw Error('Incomplete Hub listing.')
    for (const row of page.items) {
      const key = identify(row)
      if (seen.has(key)) throw Error('Hub listing changed.')
      seen.add(key)
    }
    if (!page.more) return seen.size
    page = await next(index + 1)
  }
}

/** Match the Web dashboard aggregation for legacy servers using the asset
 * count on each project, without requesting individual asset contents. */
async function projectCounts(first, next, check) {
  let assets = 0
  const projects = await completeCount(first, next, row => {
    assets += row.assetCount
    if (count(assets) === null) throw Error('Invalid Hub asset total.')
    return row.projectId
  }, check)
  return { projects, assets }
}

/** Count distinct visible saved variants only when the optional total is
 * absent. Preserve the preview even when a subsequent page fails. */
async function savedExamples(get, check) {
  const first = await get('/library?page=1&total=1').then(json)
  const result = library(first)
  if (result && first.total === undefined) {
    result.total = await completeCount(first, page => get('/library?page=' + page).then(json), row => {
      const { collection, slug, variant } = selection(row)
      return [collection, slug, variant].join('/')
    }, check).catch(() => null)
  }
  return result
}

/** One read per authenticated session at a time. Stale results, including
 * a logout and login with the same ID, cannot reach the caller. The queries
 * run independently and a failed resource never implies a zero count. */
function createHomeReader(account, sync) {
  let pending
  const guard = owner => {
    const epoch = account.epoch()
    const check = () => {
      if (!owner || account.state().profile?.id !== owner || account.epoch() !== epoch)
        throw Error('The active account changed.')
    }
    check()
    return { check, epoch }
  }
  async function search(owner, scope, filters, page) {
    const { check } = guard(owner)
    const result = await searchHub(account, owner, scope, filters, page)
    check()
    return result
  }
  async function summary(owner) {
    const { check, epoch } = guard(owner)
    if (pending?.epoch === epoch && pending.owner === owner) return pending.request
    const signal = AbortSignal.timeout(12000)
    const checkPage = () => { check(); signal.throwIfAborted() }
    const get = path => account.request(path, { cache: 'no-store', signal }, owner)
    const projects = page => search(owner, 'projects', { sort: 'updated', direction: 'desc' }, page)
      .then(result => result.projects)
    const first = projects(1).catch(() => null)
    const totals = get('/dashboard').then(async response => {
      if ([404, 405, 501].includes(response.status)) {
        await response.body?.cancel()
        return projectCounts(await first, projects, checkPage)
      }
      const data = await json(response)
      return { projects: count(data.projects), assets: count(data.assets) }
    })
    const request = Promise.all([
      get('/projects/storage').then(json).then(storage).catch(() => null),
      totals.catch(() => null),
      savedExamples(get, checkPage).catch(() => null),
      first.then(page => page?.items ?? null),
      sync.linked(owner).catch(() => []),
    ]).then(([storage, counts, library, recent, linked]) => {
      check()
      return { storage, projects: counts?.projects ?? null, assets: counts?.assets ?? null, library, recent, linked }
    })
    pending = { request, owner, epoch }
    try { return await request }
    finally { if (pending?.request === request) pending = undefined }
  }
  return { search, summary }
}

module.exports = { createHomeReader, storage }
