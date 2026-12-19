const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createHomeReader, storage } = require('../home.cjs')

const GB = 1e9
const quota = { limitBytes: 10 * GB, usedBytes: 6 * GB, reservedBytes: GB, availableBytes: 3 * GB }
const example = { collection: 'test', slug: 'demo', title: 'Demo', variant: 'default', projectId: randomUUID() }

for (const [label, input, valid] of [
  ['six used, one reserved', quota, true],
  ['empty', { ...quota, usedBytes: 0, availableBytes: 9 * GB }, true],
  ['zero quota', { ...quota, usedBytes: 0, reservedBytes: 0, limitBytes: 0, availableBytes: 0 }, true],
  ['full', { ...quota, usedBytes: 10 * GB, reservedBytes: 0, availableBytes: 0 }, true],
  ['over quota', { ...quota, usedBytes: 11 * GB, availableBytes: 0 }, true],
  ['inconsistent', { ...quota, availableBytes: 4 * GB }, false],
  ['unknown', { ...quota, usedBytes: undefined }, false],
  ['negative', { ...quota, reservedBytes: -1 }, false],
  ['fractional', { ...quota, usedBytes: 1.5 }, false],
]) test('storage | ' + label, () => assert.deepEqual(storage({ storage: input }), valid ? input : null))

/** Execute the actual native read adapter with a delayed, owner-scoped API. */
function harness() {
  const owner = randomUUID(), paths = []
  const session = { owner, epoch: 1 }
  const account = {
    epoch: () => session.epoch,
    state: () => ({ profile: { id: session.owner } }),
    async request(path, options, id) {
      assert.equal(id, owner)
      assert.equal(options.method, undefined)
      paths.push(path)
      await session.delay
      if (path === session.fail) throw Error('offline')
      if (session.respond) return session.respond(path)
      const data = path === '/projects/storage' ? { storage: quota }
        : path === '/dashboard' ? { projects: 101, assets: 0, private: 'do not expose' }
        : path.startsWith('/library?') ? { items: [{ ...example, private: 'hidden' }], more: true, total: 500 }
        : { page: 1, limit: 25, items: [], more: false }
      return Response.json({ data })
    },
  }
  return { owner, paths, session, home: createHomeReader(account, { linked: async () => [] }) }
}

test('coalesce reads without mutations, preserve full totals and project only display fields', async () => {
  const { owner, home, paths } = harness()
  const [a, b] = await Promise.all([home.summary(owner), home.summary(owner)])
  assert.deepEqual(a, b)
  assert.equal(paths.length, 4)
  assert.deepEqual(a.storage, quota)
  assert.equal(a.projects, 101)
  assert.equal(a.assets, 0)
  assert.equal(a.library.total, 500)
  assert.equal(a.library.items.length, 1)
  assert.doesNotMatch(JSON.stringify(a), /private/)
  assert.equal(a.library.items[0].projectId, example.projectId)
})

test('a storage error leaves counts, the library and search available', async () => {
  const { owner, home, session } = harness()
  session.fail = '/projects/storage'
  const value = await home.summary(owner)
  assert.equal(value.storage, null)
  assert.equal(value.projects, 101)
  assert.equal(value.library.total, 500)
  assert.deepEqual(value.recent, [])
  session.fail = undefined
  assert.deepEqual((await home.summary(owner)).storage, quota)
})

for (const change of ['account switch', 'same ID after logout']) test('reject delayed responses on ' + change, async () => {
  const { owner, home, paths, session } = harness()
  await assert.rejects(home.summary('another-owner'), /account/)
  assert.equal(paths.length, 0)
  const deferred = Promise.withResolvers()
  session.delay = deferred.promise
  const result = home.summary(owner)
  if (change === 'account switch') session.owner = randomUUID()
  else session.epoch++
  deferred.resolve()
  await assert.rejects(result, /account/)
})

/** Simulate servers predating the desktop totals endpoints. Pages contain
 * project metadata and saved variants only, with no individual asset reads. */
function legacy() {
  const context = harness()
  const project = { projectId: randomUUID(), assetCount: 3, revision: 1, name: 'Example', modes: ['2d'],
    favorite: false, size: 1024, updatedAt: '2026-12-01', createdAt: '2026-11-30' }
  const entries = {
    projects: [[project], [{ ...project, projectId: randomUUID(), assetCount: 7 }]],
    library: [[example], [{ ...example, variant: 'second' }]],
  }
  context.session.respond = path => {
    if (path === '/dashboard') return new Response(null, { status: context.session.code ?? 404 })
    if (path === '/projects/storage') return Response.json({ data: { storage: quota } })
    const page = Number(new URL(path, 'https://hub.invalid').searchParams.get('page'))
    const bucket = path.startsWith('/library?') ? 'library' : 'projects'
    const pages = entries[bucket]
    const data = { page, limit: 25, items: pages[page - 1], more: page < pages.length }
    if (bucket === 'library' && context.session.invalidTotal) data.total = -1
    return Response.json({ data })
  }
  return { ...context, entries }
}

test('legacy Hub counts all project assets and saved variants, reusing both initial pages', async () => {
  const { home, owner, paths } = legacy()
  const data = await home.summary(owner)
  assert.equal(data.projects, 2)
  assert.equal(data.assets, 10)
  assert.equal(data.library.total, 2)
  assert.equal(data.recent.length, 1)
  assert.equal(paths.length, 6)
  assert.ok(!paths.some(path => path.includes('/assets')))
})

test('only complete empty collections yield zero on an older server', async () => {
  const { home, owner, entries, paths } = legacy()
  entries.projects = entries.library = [[]]
  const data = await home.summary(owner)
  assert.deepEqual([data.projects, data.assets, data.library.total], [0, 0, 0])
  assert.equal(paths.length, 4)
})

test('repeated pages and interrupted paging do not produce partial or duplicate totals', async () => {
  const { owner, home, entries, session } = legacy()
  entries.projects[1] = entries.projects[0]
  session.fail = '/library?page=2'
  const data = await home.summary(owner)
  assert.deepEqual([data.projects, data.assets, data.library.total], [null, null, null])
  assert.equal(data.recent.length, 1)
  assert.equal(data.library.items.length, 1)
})

test('access errors and invalid totals do not trigger additional private reads', async () => {
  const { owner, home, session, paths } = legacy()
  session.code = 403
  session.invalidTotal = true
  const data = await home.summary(owner)
  assert.deepEqual([data.projects, data.assets, data.library.total], [null, null, null])
  assert.equal(paths.length, 4)
})

test('an account switch during fallback discards the result and stops requesting pages', async () => {
  const { owner, home, session, entries, paths } = legacy()
  entries.projects.push([])
  const respond = session.respond
  session.respond = path => {
    if (path.startsWith('/search/projects?page=2')) session.epoch++
    return respond(path)
  }
  await assert.rejects(home.summary(owner), /account changed/)
  assert.equal(paths.some(path => path.includes('page=3')), false)
})
