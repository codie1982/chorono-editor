const { id, json } = require('./project-sync.cjs')

const kinds = ['images', 'models', 'video', 'audio', 'fonts', 'scenes', 'other']
const modes = ['2d', '3d', 'image', 'texture']
const options = {
  sort: ['updated', 'created', 'size', 'name'], direction: ['asc', 'desc'], mode: modes,
  favorite: ['true', 'false'], kind: kinds,
}
const dates = ['createdFrom', 'createdTo', 'updatedFrom', 'updatedTo']
const common = ['q', 'name', 'mode', 'favorite', 'projectId', 'minBytes', 'maxBytes', ...dates, 'sort', 'direction']
const files = ['projectName', 'path', 'assetId', 'kind', 'extension']
const size = value => Number.isSafeInteger(value) && value >= 0

/** Convert an inclusive calendar day to a Server timestamp. Reject rollover dates. */
function timestamp(day, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return
  const iso = day + (end ? 'T23:59:59.999Z' : 'T00:00:00.000Z')
  const date = new Date(iso)
  if (Number.isFinite(+date) && date.toISOString() === iso) return iso
}

/** Validate untrusted IPC data before starting either request. The owner is
 * determined exclusively by the bearer session. No user IDs, raw DSL, URLs or
 * caller-controlled page sizes are accepted. Errors are safe for display. */
function searchPlan(scope, filters, page) {
  const all = scope === 'all'
  const limit = all ? 5 : 25
  if (!['all', 'projects', 'assets'].includes(scope) || !Number.isSafeInteger(page) ||
      page < 1 || page * limit >= 10000 || (all && page !== 1) ||
      !filters || typeof filters !== 'object' || Array.isArray(filters)) throw new Error('Invalid cloud search.')
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  for (const [key, raw] of Object.entries(filters)) {
    if (!common.includes(key) && !(scope === 'assets' && files.includes(key))) throw new Error('Unsupported search filter.')
    if (key === 'minBytes' || key === 'maxBytes') {
      if (!size(raw)) throw new Error('Enter a non-negative size in whole bytes.')
      query.set(key, String(raw))
      continue
    }
    if (typeof raw !== 'string' || raw.length > (key === 'path' ? 768 : 120) || /\p{Cc}/u.test(raw)) {
      throw new Error('Shorten the search text and remove control characters.')
    }
    let value = raw.trim()
    if (!value) continue
    if (key === 'q' && value.split(/\s+/).length > 8) throw new Error('Use up to eight search words.')
    if (Object.hasOwn(options, key) && !options[key].includes(value)) throw new Error('Choose a valid filter option.')
    if (key === 'projectId' || key === 'assetId') {
      if (!id(value)) throw new Error(key === 'projectId' ? 'Enter a valid project ID.' : 'Enter a valid asset ID.')
      value = value.toLowerCase()
    }
    if (key === 'extension') {
      value = value.replace(/^\./, '').toLowerCase()
      if (!/^[a-z0-9_-]{1,32}$/.test(value)) throw new Error('Enter a file extension such as png or mp4.')
    }
    if (dates.includes(key)) {
      value = timestamp(value, key.endsWith('To'))
      if (!value) throw new Error('Enter a valid date.')
    }
    query.set(key, value)
  }
  for (const prefix of ['created', 'updated']) {
    const from = query.get(prefix + 'From'), to = query.get(prefix + 'To')
    if (from && to && from > to) throw new Error('The start date must be on or before the end date.')
  }
  if (filters.minBytes > filters.maxBytes) throw new Error('Minimum size cannot exceed maximum size.')
  return { page, limit, query: query.toString() }
}

/** Project only the display fields and stable selection identifiers. Never
 * send internal account identifiers or unsolicited metadata to the renderer. */
function resultRow(row, assets) {
  const { projectId, revision, name, modes, favorite, size: bytes, createdAt, updatedAt } = row
  if (!id(projectId) || !size(revision) || !revision || !size(bytes) || typeof name !== 'string' ||
      !Array.isArray(modes) || typeof favorite !== 'boolean' ||
      !Number.isFinite(Date.parse(createdAt)) || !Number.isFinite(Date.parse(updatedAt))) throw new Error('Invalid search result.')
  const shared = { projectId, revision, name, favorite, size: bytes, createdAt, updatedAt }
  if (assets) {
    const { assetId, path, kind, projectName } = row
    if (!id(assetId) || typeof path !== 'string' || !kinds.includes(kind) || typeof projectName !== 'string') {
      throw new Error('Invalid asset result.')
    }
    return { ...shared, assetId, path, kind, projectName }
  }
  if (!size(row.assetCount)) throw new Error('Invalid project result.')
  return { ...shared, modes: modes.filter(mode => options.mode.includes(mode)), assetCount: row.assetCount }
}

/** Run a bounded, read-only search for the currently displayed account.
 * Reject stale completions even if sign-out happened during body decoding.
 * The server owns indexing, current-revision checks and MongoDB fallback. */
async function searchHub(account, owner, scope, filters, page) {
  const current = () => owner && account.state().profile?.id === owner
  if (!current()) throw new Error('Sign in to search your cloud.')
  let plan
  try { plan = searchPlan(scope, filters, page) }
  catch (error) { return { error: error.message } }
  const signal = AbortSignal.timeout(15000)
  /** Skip unselected collections and verify pagination before exposing any rows. */
  async function read(type) {
    if (scope !== 'all' && scope !== type) return
    const data = await account.request('/search/' + type + '?' + plan.query, { signal }, owner).then(json)
    if (data.page !== plan.page || data.limit !== plan.limit || typeof data.more !== 'boolean' ||
        !Array.isArray(data.items) || data.items.length > plan.limit) throw new Error('Invalid search page.')
    return { items: data.items.map(row => resultRow(row, type === 'assets')), more: data.more }
  }
  const [projects, assets] = await Promise.all([read('projects'), read('assets')])
  if (!current()) throw new Error('The account changed.')
  return { projects, assets }
}

module.exports = { searchHub }
