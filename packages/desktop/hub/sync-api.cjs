const { bounded } = require('./account.cjs')

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const id = value => typeof value === 'string' && uuid.test(value)
const body = (method, value) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
const resource = project => '/projects/' + project.id
const bytes = value => Number.isSafeInteger(value) && value >= 0

/** Preserve Hub status codes for terminal deletions and retryable conflicts. */
async function json(response) {
  const buffer = await bounded(response, 4 * 1024 ** 2)
  const payload = buffer.length ? JSON.parse(buffer) : {}
  if (!response.ok) throw Object.assign(new Error(payload.message || 'Chorono Hub is unavailable.'), { status: response.status })
  return payload.data
}

/** Check up to 200 links in one owner-scoped request. Two local folders can
 * share a manifest UUID. Each compares its own baseline with the returned revision.
 * An incomplete response must never authorize a new registration. */
async function revisions(account, owner, records) {
  const unique = new Map(records.map(record => [record.id, record.revision ?? 0]))
  const projects = Array.from(unique, ([id, revision]) => ({ id, revision }))
  const result = await account.request('/projects/revisions', body('POST', { projects }), owner).then(json)
  const items = new Map()
  for (const item of result.items) {
    if (!unique.has(item.id) || items.has(item.id) || !['missing', 'deleted', 'unchanged', 'changed'].includes(item.status) ||
      (item.status !== 'missing' && (!Number.isSafeInteger(item.revision) || item.revision < 1))) {
      throw new Error('Invalid project revision response.')
    }
    items.set(item.id, item)
  }
  if (items.size !== projects.length) throw new Error('Incomplete project revision response.')
  return items
}

/** One lazy, mutable allowance per active account and queue drain. Hub already
 * excludes its open reservations. Retain negative headroom while over quota so
 * shrinking a file only releases usable space after the overage is paid down. */
async function storage(account, owner) {
  const check = () => {
    if (!owner || account.state().profile?.id !== owner) throw new Error('The account changed.')
  }
  check()
  const data = await account.request('/projects/storage', { cache: 'no-store' }, owner).then(json)
  check()
  const { usedBytes, reservedBytes, limitBytes, availableBytes } = data?.storage ?? {}
  const { projectBytes, fileBytes } = data?.limits ?? {}
  if (![usedBytes, reservedBytes, limitBytes, availableBytes, projectBytes, fileBytes].every(bytes)) {
    throw new Error('Cannot verify cloud storage limits.')
  }
  const free = Math.min(availableBytes, limitBytes - usedBytes - reservedBytes)
  return { projectBytes, fileBytes, limitBytes, free }
}

module.exports = { body, id, json, resource, revisions, storage }
