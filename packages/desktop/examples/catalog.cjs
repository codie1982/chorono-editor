const { setTimeout: sleep } = require('node:timers/promises')
const { key, selection } = require('./protocol.cjs')

const apiOrigin = 'https://api.chorono.com'
const mediaOrigin = 'https://cdn.chorono.com'
const catalogPath = '/api/v1/animation-samples'
const projectLimit = 32 * 1024 * 1024
const catalogLimit = 2 * 1024 * 1024
const mediaId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

/** Read UTF-8 JSON with a decoded byte limit. Cancel over-limit responses
 * even when the origin omits Content-Length or uses content encoding. */
async function readJsonText(response, limit, message, expectedSize) {
  const length = response.headers.get('content-length')
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
      || Number(length) > limit || !response.body) {
    await response.body?.cancel()
    throw new Error(message)
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new Error(message)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (expectedSize !== undefined && size !== expectedSize) throw new Error(message)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)) }
  catch { throw new Error(message) }
}

/** Derive the only allowed file paths from the validated record and immutable
 * media ID. Published project metadata never becomes a free-form fetch URL. */
function publishedProject(asset, collection, slug) {
  if (!asset || typeof asset.id !== 'string' || asset.id.length !== 36 || !mediaId.test(asset.id) || !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > projectLimit) return
  const suffix = '/' + collection + '/' + slug + '/json/' + asset.id
  const cdn = mediaOrigin + '/animation-media' + suffix
  const api = apiOrigin + '/api/v1/animation-media' + suffix
  if (asset.url === cdn || asset.url === api) return { url: asset.url, size: asset.size }
}

/** Validate one public catalog row. Cards intentionally omit media URLs. */
function card(item) {
  if (!item || !key(item.collection, 100) || !key(item.slug, 100)
      || typeof item.title !== 'string' || !item.title.trim() || item.title.length > 240
      || typeof item.description !== 'string' || item.description.length > 2000) throw new Error('Invalid Chorono examples catalog data.')
  return { collection: item.collection, slug: item.slug, title: item.title, description: item.description }
}

/** Shared desktop client for the public catalog and launch acceptance.
 * The optional transport is for local contract tests. Production origins are fixed. */
function createExampleCatalog(fetcher = globalThis.fetch) {
  async function catalog(path) {
    const response = await fetcher(apiOrigin + catalogPath + path, {
      redirect: 'error', signal: AbortSignal.timeout(6000),
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(response.status === 404 ? 'This animation example is no longer available.' : 'Could not reach the Chorono examples catalog.')
    }
    const message = 'Invalid Chorono examples catalog data.'
    try {
      const { data } = JSON.parse(await readJsonText(response, catalogLimit, message))
      if (!data) throw new Error(message)
      return data
    } catch { throw new Error(message) }
  }

  async function example(collection, slug) {
    selection({ collection, slug, variant: 'default' })
    const { item } = await catalog('/' + collection + '/' + slug)
    const identity = card(item)
    if (identity.collection !== collection || identity.slug !== slug) throw new Error('The catalog returned a different animation example.')
    const variants = new Map()
    const entries = item.variants ?? (item.media?.json ? [{ key: 'default', label: 'Original', project: item.media.json }] : [])
    if (!Array.isArray(entries) || entries.length > 16) throw new Error('Invalid Chorono example variants.')
    for (const entry of entries) {
      if (!entry || !key(entry.key, 32) || variants.has(entry.key) || typeof entry.label !== 'string'
          || !entry.label.trim() || entry.label.length > 120) throw new Error('Invalid Chorono example variants.')
      const project = publishedProject(entry.project, collection, slug)
      if (project) variants.set(entry.key, { key: entry.key, label: entry.label, project })
    }
    return { ...identity, variants }
  }

  return {
    /** Search the published catalog in bounded pages. */
    async list(page) {
      if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error('Invalid examples page.')
      const data = await catalog('?page=' + page + '&pageSize=24')
      if (!Array.isArray(data.items) || data.items.length > 24 || !Number.isSafeInteger(data.total) || data.total < 0)
        throw new Error('Invalid Chorono examples catalog data.')
      return { items: data.items.map(card), more: page < 10000 && data.total > page * 24 }
    },
    /** Read display metadata and variants without exposing project URLs. */
    async inspect(collection, slug) {
      const { variants, ...details } = await example(collection, slug)
      return { ...details, variants: [...variants.values()].map(({ key, label }) => ({ key, label })) }
    },
    /** Return source bytes as text for the established portable-project loader. */
    async load(value) {
      const { collection, slug, variant } = selection(value)
      const item = await example(collection, slug)
      const asset = item.variants.get(variant)?.project
      if (!asset) throw new Error('The selected example variant is no longer available.')
      const response = await fetcher(asset.url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('Could not load the selected Chorono example.')
      }
      const invalid = 'The example is not a valid Chorono project.'
      const json = await readJsonText(response, projectLimit, invalid, asset.size)
      let scene
      try { scene = JSON.parse(json) } catch { throw new Error(invalid) }
      if (!scene || typeof scene.formatVersion !== 'string' || !scene.formatVersion
          || !['width', 'height', 'durationMs', 'frameRate'].every(field => Number.isFinite(scene.composition?.[field]) && scene.composition[field] > 0)
          || !Array.isArray(scene.layers) || !Array.isArray(scene.timelines)) throw new Error(invalid)
      return { title: item.title, json }
    },
    /** Retry registration races and transient errors for at most four seconds.
     * A 409 means the web library action already owns the attempt. */
    async accept({ attempt, collection, slug, variant }) {
      const expires = performance.now() + 4000
      const signal = AbortSignal.timeout(4000)
      const url = apiOrigin + '/api/v1/example-launches/' + attempt + '/accept'
      while (!signal.aborted) {
        let status
        try {
          const response = await fetcher(url, {
            method: 'POST', redirect: 'error', signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ v: 1, collection, slug, variant }),
          })
          status = response.status
          await response.body?.cancel()
        } catch { /* Retry transport failure while the acceptance window is open. */ }
        if (status === 204) return true
        if (status === 409) return false
        if (status && status !== 404 && status !== 429 && status < 500) break
        const remaining = expires - performance.now()
        if (remaining <= 0) break
        await sleep(Math.min(250, remaining))
      }
      throw new Error('Could not confirm opening this example with Chorono.')
    },
  }
}

module.exports = { createExampleCatalog }
