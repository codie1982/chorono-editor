const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const io = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { createProjectSync } = require('../project-sync.cjs')
const { createDownloads } = require('../downloads.cjs')
const { hash } = require('../sync-files.cjs')

const reply = data => Response.json({ data })
const fail = (status, message) => Response.json({ message }, { status })

/** Real native folders with a deterministic, owner-scoped subset of Desktop
 * Hub. Record requests including failed PUTs, not just final cloud state. */
async function fixture(t) {
  const profile = await io.realpath(await io.mkdtemp(join(tmpdir(), 'chorono-sync-')))
  const owner = randomUUID()
  const calls = [], cards = [], cloud = new Map(), blobs = new Map()
  const states = new Map()
  const hub = { owner, limit: 100, reserved: 0, listings: 0 }
  const projects = {
    async cards() { hub.listings++; return cards },
    async revealProject(key) { return cards.find(card => card.key === key).root },
  }
  const account = {
    state: () => ({ profile: { id: hub.owner } }),
    async request(path, options, expected) {
      assert.equal(expected, owner)
      const method = options.method ?? 'GET'
      const [route, query] = path.split('?')
      const [, , id, part, assetId] = route.split('/')
      const params = new URLSearchParams(query)
      calls.push({ route, method, params })
      if (hub.intercept) {
        const result = await hub.intercept(route, method)
        if (result) return result
      }
      if (route === '/projects/revisions') {
        const { projects } = JSON.parse(options.body)
        assert.equal(new Set(projects.map(p => p.id)).size, projects.length)
        return reply({ items: projects.map(({ id, revision }) => {
          const doc = cloud.get(id)
          if (!doc) return { id, status: 'missing' }
          return { id, revision: doc.revision, status: doc.deleted ? 'deleted' : revision === doc.revision ? 'unchanged' : 'changed' }
        }) })
      }
      if (route === '/projects/storage') {
        const usedBytes = [...cloud.values()].reduce((total, doc) => total + doc.byteCount, 0)
        return reply({
          storage: { usedBytes, limitBytes: hub.limit, reservedBytes: hub.reserved,
            availableBytes: Math.max(0, hub.limit - usedBytes - hub.reserved) },
          limits: { projectBytes: 80, fileBytes: 64 },
        })
      }
      if (!part && method === 'PUT') {
        const { sceneModes, sceneRevision } = JSON.parse(options.body)
        const current = cloud.get(id)
        if (current) {
          assert.equal(sceneRevision, current.revision)
          current.sceneModes = sceneModes
          current.revision++
        } else cloud.set(id, {
          id, sceneModes, revision: 1, folders: [{ path: 'assets/raw', system: true }], assets: [], storageLimit: 80, byteCount: 0,
        })
      }
      const doc = cloud.get(id)
      if (part === 'folders' && method === 'PATCH') {
        const { revision, folders } = JSON.parse(options.body)
        assert.equal(revision, doc.revision)
        for (const path of folders) doc.folders.push({ path, system: false })
        doc.revision++
        return reply(doc)
      }
      if (!part) return reply(doc)
      if (assetId) return new Response(blobs.get(assetId))
      if (part !== 'assets') return fail(400, 'Unexpected request')
      const filename = params.get('path')
      const prior = doc.assets.find(asset => asset.path === filename)
      assert.equal(params.get('revision'), String(doc.revision))
      assert.equal(params.get('base'), prior?.hash ?? '')
      assert.equal(params.get('hash'), hash(options.body))
      return reply(publish(doc, filename, options.body))
    },
  }
  /** Simulate either a Web edit or a successful Editor upload. */
  function publish(doc, path, input) {
    const bytes = Buffer.from(input)
    const asset = { path, id: randomUUID(), size: bytes.length, hash: hash(bytes) }
    blobs.set(asset.id, bytes)
    doc.assets = doc.assets.filter(item => item.path !== path).concat(asset)
    doc.byteCount = doc.assets.reduce((total, entry) => total + entry.size, 0)
    doc.revision++
    return asset
  }
  /** Keep the index and workspace on disk across process lifetimes. */
  function restart() {
    hub.sync?.stop()
    hub.sync = createProjectSync({ profile, projects, account, changed: (key, state) => states.set(key, state) })
    calls.length = 0
    states.clear()
  }
  async function project(content) {
    const id = randomUUID(), key = hash(id)
    const root = join(profile, id)
    await io.mkdir(join(root, 'assets/raw'), { recursive: true })
    await io.mkdir(join(root, 'content'))
    const save = data => io.writeFile(join(root, 'content/main.chorono.json'), JSON.stringify({
      composition: { id: 'Blank' }, layers: [], timelines: [{ tracks: [] }], assets: [], ...data,
    }))
    await save()
    cards.push({ id, key, root, available: true, name: 'Example' })
    const filename = name => join(root, 'assets/raw', name)
    if (content) await io.writeFile(filename('one'), content)
    return { id, key, root, filename, save, doc: () => cloud.get(id), refresh: () => hub.sync.refresh(key, true) }
  }
  restart()
  t.after(async () => { hub.sync.stop(); await io.rm(profile, { recursive: true, force: true }) })
  /** Follow the desktop consent flow before reading a remote asset body. */
  async function receive(p, path) {
    const downloads = createDownloads({ account, sync: hub.sync })
    const plan = await downloads.review(owner, p.id, p.key)
    const file = plan.files.find(item => item.path === path)
    assert.ok(file)
    await downloads.approve(plan.token, [file.id])
  }
  return Object.assign(hub, { receive, calls, project, publish, restart, states,
    copyTo: root => createDownloads({ account, sync: hub.sync, chooseFolder: async () => root }),
    uploads: () => calls.filter(call => call.method === 'PUT' && call.route.endsWith('/assets')) })
}

test('the entire first batch must fit before registration, then a quota raise resumes it', async t => {
  const h = await fixture(t)
  h.limit = 10
  h.reserved = 2
  const p = await h.project('123')
  await io.writeFile(p.filename('two'), '123456')
  assert.match((await p.refresh()).message, /cloud storage/)
  assert.equal(p.doc(), undefined)
  assert.equal(h.calls.some(call => call.method === 'PUT'), false)
  assert.equal(await io.readFile(p.filename('two'), 'utf8'), '123456')
  h.limit = 11
  await h.sync.bindPending()
  assert.equal(h.states.get(p.key).status, 'synced')
  assert.equal(p.doc().byteCount, 9)
})

test('existing projects hold the full group and count only the growth of replacements', async t => {
  const h = await fixture(t)
  const p = await h.project('abc')
  await p.refresh()
  h.limit = 8
  h.calls.length = 0
  await io.writeFile(p.filename('one'), 'abcdef')
  await io.writeFile(p.filename('two'), '123')
  assert.equal((await p.refresh()).status, 'pending')
  assert.equal(h.uploads().length, 0)
  assert.equal(p.doc().byteCount, 3)
  h.limit = 9
  assert.equal((await p.refresh()).status, 'synced')
  assert.equal(h.uploads().length, 2)
  assert.equal(p.doc().byteCount, 9)
})

test('zero and malformed server limits block replacements without touching local files', async t => {
  const h = await fixture(t)
  const p = await h.project('abc')
  await p.refresh()
  h.limit = 0
  h.calls.length = 0
  await io.writeFile(p.filename('one'), 'x')
  assert.match((await p.refresh()).message, /disabled/)
  h.intercept = route => route === '/projects/storage' && reply({ storage: {} })
  assert.match((await p.refresh()).message, /verify cloud storage/)
  assert.equal(h.uploads().length, 0)
  assert.equal(p.doc().byteCount, 3)
  assert.equal(await io.readFile(p.filename('one'), 'utf8'), 'x')
})

test('one poll and one allowance cover concurrent projects, including held bytes and a quota increase', async t => {
  const h = await fixture(t)
  h.limit = 12
  h.reserved = 3
  const cards = [await h.project('12345'), await h.project('12345')]
  for (const card of cards) await h.sync.track(card, null)
  await h.sync.bindPending()
  assert.equal(h.listings, 1)
  assert.equal(h.calls.filter(call => call.route === '/projects/storage').length, 1)
  assert.equal(h.uploads().length, 1)
  assert.deepEqual(cards.map(card => h.states.get(card.key).status).sort(), ['pending', 'synced'])
  h.calls.length = 0
  await h.sync.bindPending()
  assert.deepEqual(h.calls.map(call => call.route), ['/projects/revisions', '/projects/storage'])
  h.reserved = 0
  await h.sync.bindPending()
  assert.equal(h.uploads().length, 1)
  h.calls.length = 0
  await h.sync.bindPending()
  assert.deepEqual(h.calls.map(call => call.route), ['/projects/revisions'])
  await io.writeFile(cards[0].filename('one'), '1234567')
  await h.sync.bindPending()
  assert.equal(h.uploads().length, 1)
  assert.equal(cards[0].doc().byteCount, 7)
})

test('over-limit accounts can download and shrink without incorrectly crediting the overage', async t => {
  const h = await fixture(t)
  const p = await h.project('12345678')
  await p.refresh()
  h.publish(p.doc(), 'assets/raw/web', 'web')
  h.limit = 5
  await io.writeFile(p.filename('one'), '123')
  await io.writeFile(p.filename('two'), 'a')
  h.calls.length = 0
  const result = await p.refresh()
  assert.equal(result.status, 'pending')
  assert.match(result.message, /cloud storage/)
  await assert.rejects(io.stat(p.filename('web')), { code: 'ENOENT' })
  await h.receive(p, 'assets/raw/web')
  assert.equal(await io.readFile(p.filename('web'), 'utf8'), 'web')
  assert.deepEqual(h.uploads().map(call => call.params.get('path')), ['assets/raw/one'])
  h.limit = 7
  assert.equal((await p.refresh()).status, 'synced')
  assert.equal(p.doc().byteCount, 7)
})

test('server file and project caps stop the body before upload', async t => {
  const h = await fixture(t)
  const p = await h.project('a'.repeat(65))
  assert.match((await p.refresh()).message, /upload limit/)
  await io.writeFile(p.filename('one'), 'a'.repeat(60))
  assert.equal((await p.refresh()).status, 'synced')
  await io.writeFile(p.filename('two'), 'a'.repeat(21))
  assert.match((await p.refresh()).message, /project/)
  assert.equal(h.uploads().length, 1)
})

test('Web removal and move survive offline edits, restart and native rename while new files still upload', async t => {
  const h = await fixture(t)
  const p = await h.project('original')
  await io.writeFile(p.filename('moving'), 'content')
  await p.refresh()
  const doc = p.doc()
  doc.assets = doc.assets.filter(item => item.path.endsWith('moving'))
  doc.assets[0].path = 'assets/raw/moved'
  doc.byteCount = 7
  doc.revision++
  h.restart()
  await io.writeFile(p.filename('one'), 'offline')
  await io.writeFile(p.filename('two'), 'new')
  assert.deepEqual((await p.refresh()).localOnly.sort(), ['assets/raw/moving', 'assets/raw/one'])
  await assert.rejects(io.stat(p.filename('moved')), { code: 'ENOENT' })
  await h.receive(p, 'assets/raw/moved')
  assert.equal(await io.readFile(p.filename('moved'), 'utf8'), 'content')
  assert.deepEqual(h.uploads().map(call => call.params.get('path')), ['assets/raw/two'])
  await io.rename(p.filename('one'), p.filename('renamed'))
  await h.sync.relocate(p.key, { kind: 'rename', source: 'assets/raw/one', name: 'renamed' })
  await p.refresh()
  h.restart()
  assert.ok((await p.refresh()).localOnly.includes('assets/raw/renamed'))
  assert.equal(h.uploads().length, 0)
  assert.equal(await io.readFile(p.filename('renamed'), 'utf8'), 'offline')
})

test('deleted projects stay local after restart and are absent from subsequent polls', async t => {
  const h = await fixture(t)
  const p = await h.project('private')
  await p.refresh()
  p.doc().deleted = true
  h.calls.length = 0
  assert.equal((await p.refresh()).status, 'deleted')
  assert.deepEqual(h.calls.map(call => call.route), ['/projects/revisions'])
  h.restart()
  await h.sync.bindPending()
  assert.equal((await p.refresh()).status, 'deleted')
  assert.equal(h.calls.length, 0)
  assert.equal(await io.readFile(p.filename('one'), 'utf8'), 'private')
  h.owner = randomUUID()
  await assert.rejects(p.refresh(), /different account/)
})

test('410 at first registration is terminal and an incomplete batch never registers a project', async t => {
  const h = await fixture(t)
  const p = await h.project('private')
  h.intercept = () => reply({ items: [] })
  assert.equal((await p.refresh()).status, 'pending')
  assert.equal(h.calls.length, 1)
  h.intercept = (_, method) => method === 'PUT' && fail(410, 'Gone')
  assert.equal((await p.refresh()).status, 'deleted')
  h.restart()
  assert.equal((await p.refresh()).status, 'deleted')
  assert.deepEqual(h.calls, [])
})

test('only a removed-path 409 is durable, revision contention retries and divergent edits stay separate', async t => {
  const h = await fixture(t)
  const p = await h.project('old')
  h.intercept = route => route.endsWith('/assets') && fail(409, 'This path was removed in the cloud. Use a new path.')
  assert.deepEqual((await p.refresh()).localOnly, ['assets/raw/one'])
  h.restart()
  h.intercept = route => route.endsWith('/assets') && fail(409, 'The project changed.')
  await io.writeFile(p.filename('two'), 'v1')
  assert.equal((await p.refresh()).status, 'pending')
  h.intercept = null
  assert.equal((await p.refresh()).status, 'synced')
  assert.deepEqual(h.uploads().map(call => call.params.get('path')), ['assets/raw/two', 'assets/raw/two'])
  h.publish(p.doc(), 'assets/raw/two', 'web')
  await io.writeFile(p.filename('two'), 'local')
  const state = await p.refresh()
  assert.equal(state.status, 'conflict')
  assert.deepEqual(state.conflicts, ['assets/raw/two'])
  assert.equal(await io.readFile(p.filename('two'), 'utf8'), 'local')
  assert.equal(h.uploads().length, 2)
})

test('missing linked projects and unavailable quotas never authorize speculative writes', async t => {
  const h = await fixture(t)
  const p = await h.project('private')
  h.intercept = route => route === '/projects/storage' && fail(503, 'Storage unavailable')
  assert.equal((await p.refresh()).status, 'pending')
  assert.equal(h.uploads().length, 0)
  h.intercept = null
  assert.equal((await p.refresh()).status, 'synced')
  h.restart()
  h.intercept = () => reply({ items: [{ id: p.id, status: 'missing' }] })
  assert.equal((await p.refresh()).status, 'pending')
  assert.deepEqual(h.calls.map(call => call.method), ['POST'])
})

test('switching accounts during a quota check cancels upload and prevents cross-account imports', async t => {
  const h = await fixture(t)
  const p = await h.project('private')
  h.intercept = route => {
    if (route === '/projects/storage') h.owner = randomUUID()
  }
  await assert.rejects(p.refresh(), /account changed/)
  assert.equal(h.uploads().length, 0)
  await assert.rejects(h.sync.importBytes(p.key, 'assets/raw', 'other', Buffer.from('foreign'), h.owner), /different account/)
  await assert.rejects(io.stat(p.filename('other')), { code: 'ENOENT' })
})

test('a new Web revision during upload stops the stale write and converges without retrying the deletion', async t => {
  const h = await fixture(t)
  const p = await h.project('first')
  await p.refresh()
  await io.writeFile(p.filename('one'), 'changed')
  h.calls.length = 0
  h.intercept = route => {
    if (route.endsWith('/assets')) {
      const doc = p.doc()
      doc.assets = []
      doc.byteCount = 0
      doc.revision++
      return fail(409, 'The project changed. Refresh it and try again.')
    }
  }
  assert.equal((await p.refresh()).status, 'pending')
  assert.equal(h.uploads()[0].params.get('revision'), '2')
  assert.deepEqual((await p.refresh()).localOnly, ['assets/raw/one'])
  assert.equal(h.uploads().length, 1)
  assert.equal(await io.readFile(p.filename('one'), 'utf8'), 'changed')
})


test('scene-only saves reclassify the same link, including the last scene deletion', async t => {
  const h = await fixture(t)
  const p = await h.project()
  await p.save({ assets: [{ type: 'image', name: 'reference.png' }] })
  assert.equal((await p.refresh()).status, 'synced')
  assert.deepEqual(p.doc().sceneModes, [])
  const models = [{ id: 'studio' }]
  await p.save({ projectModelScenes: models, assets: [{ type: 'image', name: 'texture.png' }] })
  await p.refresh()
  assert.deepEqual(p.doc().sceneModes, ['3d'])
  const assets = [{ editableImage: { id: 'paint', frames: ['one'], layers: [] } }]
  await p.save({ layers: [{ id: 'rect' }], assets, projectModelScenes: models })
  await p.refresh()
  assert.deepEqual(p.doc().sceneModes, ['image', '2d', '3d'])
  await p.save({ assets })
  await p.refresh()
  assert.deepEqual(p.doc().sceneModes, ['image'])
  await p.save()
  await p.refresh()
  assert.deepEqual(p.doc().sceneModes, [])
  assert.equal(p.doc().revision, 5)
  assert.equal(h.uploads().length, 0)
  h.restart()
  await p.refresh()
  assert.equal(p.doc().revision, 5)
  delete p.doc().sceneModes
  p.doc().revision++
  await p.refresh()
  assert.deepEqual(p.doc().sceneModes, [])
})

test('inactive present documents count, undo and a corrupt source never replace the last good classification', async t => {
  const h = await fixture(t)
  const p = await h.project()
  const present = { composition: { id: 'alt' }, layers: [], timelines: [], assets: [] }
  await p.save({ editorSession: { version: 3, workspace2D: { activeId: 'main',
    scenes: [{ id: 'main' }, { id: 'alt', present, history: { projectModelScenes: [{ id: 'old' }] } }] } } })
  await p.refresh()
  assert.deepEqual(p.doc().sceneModes, ['2d'])
  await p.save({ layers: null })
  assert.equal((await p.refresh()).status, 'pending')
  assert.deepEqual(p.doc().sceneModes, ['2d'])
})

test('oversized local assets block the upload before registration and can be corrected', async t => {
  const h = await fixture(t)
  const p = await h.project('abc')
  await io.truncate(p.filename('one'), 64 * 1024 ** 2 + 1)
  const status = await p.refresh()
  assert.equal(status.status, 'pending')
  assert.deepEqual(status.ignored, ['assets/raw/one'])
  assert.equal(h.calls.some(call => call.method === 'PUT'), false)
  await io.writeFile(p.filename('one'), 'abc')
  assert.equal((await p.refresh()).status, 'synced')
})

test('a reviewed model and render frame reach a clean second folder only for the original account', async t => {
  const h = await fixture(t)
  const p = await h.project()
  const target = await io.realpath(await io.mkdtemp(join(tmpdir(), 'chorono-hub-copy-')))
  t.after(() => io.rm(target, { recursive: true, force: true }))
  const model = Buffer.from('skinned model bytes')
  const png = Buffer.from('rendered frame bytes')
  const frame = 'assets/render-sequences/' + hash(png) + '.png'
  const mesh = 'assets/models/' + hash(model) + '.glb'
  const transport = 'assets/other/chorono-frame-' + hash(png) + '.png'
  for (const [path, data] of [[mesh, model], [frame, png]]) {
    await io.mkdir(join(p.root, path, '..'), { recursive: true })
    await io.writeFile(join(p.root, path), data)
  }
  h.limit = model.length + png.length - 1
  assert.equal((await p.refresh()).status, 'pending')
  assert.equal(h.uploads().length, 0)
  h.limit++
  const result = await p.refresh()
  assert.equal(result.status, 'synced', result.message)
  assert.deepEqual(result.localOnly, [])
  assert.deepEqual(p.doc().assets.map(a => a.path).sort(), [mesh, transport].sort())
  h.restart()
  const downloads = h.copyTo(target)
  const owner = h.owner
  const stale = await downloads.review(owner, p.id)
  assert.equal(stale.files.length, 2)
  h.owner = randomUUID()
  await assert.rejects(downloads.approve(stale.token, stale.files.map(file => file.id)))
  assert.deepEqual(await io.readdir(target), [])
  h.owner = owner
  const current = await downloads.review(owner, p.id)
  await downloads.approve(current.token, current.files.map(file => file.id))
  for (const [path, data] of [[mesh, model], [frame, png]]) {
    assert.equal(hash(await io.readFile(join(target, path))), hash(data))
    assert.deepEqual(await io.readFile(join(p.root, path)), data)
  }
  await assert.rejects(io.stat(join(target, transport)), { code: 'ENOENT' })
  assert.equal((await downloads.review(owner, p.id)).files.length, 0)
  assert.equal(h.uploads().length, 0)
})
