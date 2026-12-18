const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomUUID } = require('node:crypto')
const io = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createProjectSync } = require('../project-sync.cjs')
const { createDownloads } = require('../downloads.cjs')
const { hash, readLocal } = require('../sync-files.cjs')

/** Real temporary folders with a deterministic two-page Hub. Track every
 * body request separately from the metadata needed to present a choice. */
async function harness(t, { linked = true, space } = {}) {
  const dir = await io.realpath(await io.mkdtemp(join(tmpdir(), 'chorono-review-')))
  t.after(() => io.rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'local')
  await io.mkdir(join(root, 'assets'), { recursive: true })
  await io.mkdir(join(root, 'content'))
  await io.writeFile(join(root, 'content/main.chorono.json'), JSON.stringify({
    composition: { id: 'main' }, assets: [], layers: [], timelines: [],
  }))
  const owner = randomUUID(), key = 'a'.repeat(64), projectId = randomUUID()
  const card = { key, id: projectId, name: 'Sample', available: true }
  const payloads = [Buffer.alloc(524288, 1), Buffer.alloc(1048576, 2)]
  const files = payloads.map((body, index) => ({ id: randomUUID(), hash: hash(body),
    path: 'assets/images/image-' + index + '.png', size: body.length }))
  const project = { id: projectId, revision: 1, name: 'Sample', byteCount: 1572864, storageLimit: 4000000, sceneModes: [], folders: [{ path: 'assets/images' }], assets: files }
  const state = { owner, epoch: 1, requests: [], bodies: [], progress: [], root }
  if (linked) await io.writeFile(join(dir, 'chorono-hub-projects.json'), JSON.stringify([{ owner, key, id: projectId }]))
  const account = {
    state: () => ({ profile: { id: state.owner } }), epoch: () => state.epoch,
    async request(path, options = {}, user) {
      assert.equal(user, owner)
      state.requests.push([options.method ?? 'GET', path])
      if (state.offline) throw Error('offline')
      if (path === '/projects/revisions') return Response.json({ data: { items: [
        { id: projectId, revision: project.revision, status: 'changed' },
      ] } })
      if (path.startsWith('/search/projects?')) {
        const page = Number(new URL(path, 'https://hub.invalid').searchParams.get('page'))
        const row = { projectId, revision: 1, modes: ['2d'], favorite: false, size: 1572864, assetCount: 2,
          name: 'Sample', createdAt: '2026-10-01', updatedAt: '2026-11-02' }
        return Response.json({ data: { page, limit: 25, more: page === 1, items: page === 2 ? [row] : [] } })
      }
      const index = files.findIndex(item => path.endsWith('/assets/' + item.id))
      if (index < 0) return Response.json({ data: project })
      state.bodies.push(index)
      await state.onRead?.(index, options.signal)
      if (state.response) return state.response(index, options.signal)
      return new Response(payloads[index])
    },
  }
  const sync = createProjectSync({ profile: dir, account, projects: {
    cards: async () => [card], revealProject: async () => state.root,
  } })
  const downloads = createDownloads({ account, sync, chooseFolder: async () => state.picked, space,
    progress: data => { state.progress.push(data); state.onProgress?.(data) } })
  t.after(() => { downloads.invalidate(true); sync.stop() })
  return { dir, root, owner, key, projectId, files, payloads, project, state, sync, downloads,
    review: () => downloads.review(owner, projectId, key) }
}

test('a stale search revision cannot open a review for a replacement asset', async t => {
  const h = await harness(t)
  const selection = { id: h.files[0].id, folder: 'assets/images', revision: h.project.revision }
  h.project.revision++
  await assert.rejects(h.downloads.review(h.owner, h.projectId, h.key, selection), /project changed/)
  assert.deepEqual(h.state.bodies, [])
  const current = await h.downloads.review(h.owner, h.projectId, h.key, { ...selection, revision: h.project.revision })
  assert.deepEqual(current.files.map(item => item.id), [selection.id])
  assert.deepEqual(h.state.bodies, [])
})

test('new device lists all pages, selecting or deferring a folder writes nothing', async t => {
  const h = await harness(t, { linked: false })
  const offers = await h.downloads.discover(h.owner)
  assert.equal(offers[0].bytes, 1572864)
  assert.equal(offers[0].count, 2)
  assert.equal(h.state.requests.length, 2)
  assert.equal(await h.downloads.review(h.owner, h.projectId), null)
  h.state.picked = h.root
  const plan = await h.downloads.review(h.owner, h.projectId)
  h.downloads.cancel(plan.token)
  await assert.rejects(h.downloads.approve(plan.token, [h.files[0].id]), /Review/)
  assert.deepEqual(h.state.bodies, [])
  assert.ok(h.state.requests.every(([method]) => method === 'GET'))
  assert.deepEqual(await io.readdir(h.dir), ['local'])
  assert.deepEqual(await io.readdir(join(h.root, 'assets')), [])
})

test('one-way folder copy is omitted on the next scan without enrolling the folder', async t => {
  const h = await harness(t, { linked: false })
  h.state.picked = h.root
  const plan = await h.downloads.review(h.owner, h.projectId)
  await h.downloads.approve(plan.token, h.files.map(item => item.id))
  assert.deepEqual(await h.downloads.discover(h.owner), [])
  assert.deepEqual(await h.sync.linked(h.owner), [])
  assert.ok(h.state.requests.every(([method]) => method === 'GET'))
  h.state.epoch++
  assert.equal((await h.downloads.discover(h.owner))[0].count, 2)
})

test('linked empty project, hashless remote, repeated refresh and queue never download', async t => {
  const h = await harness(t)
  delete h.files[0].hash
  for (let i = 0; i < 2; i++) {
    const status = await h.sync.refresh(h.key, true)
    assert.equal(status.status, 'review', status.message)
    assert.equal(status.downloads, 2)
    assert.equal(status.bytesPending, 1572864)
  }
  h.sync.queue(h.key)
  await h.sync.refresh(h.key)
  assert.deepEqual(h.state.bodies, [])
  assert.deepEqual(await io.readdir(join(h.root, 'assets')), [])
})

test('approval covers selected IDs once, progress is in bytes, subsequent offer excludes local files', async t => {
  const h = await harness(t)
  const plan = await h.review()
  assert.deepEqual(plan.files.map(item => item.size), [524288, 1048576])
  assert.deepEqual(await h.downloads.approve(plan.token, [h.files[0].id]), { count: 1, bytes: 524288 })
  assert.deepEqual(h.state.bodies, [0])
  const [saved] = h.downloads.list(h.owner)
  assert.deepEqual(h.state.progress.at(-1), { owner: h.owner, items: [saved] })
  assert.equal(saved.token, plan.token)
  assert.equal(saved.status, 'completed')
  assert.equal(saved.count, 1)
  assert.equal(saved.total, 1)
  assert.equal(saved.bytes, 524288)
  assert.equal(saved.totalBytes, 524288)
  await assert.rejects(h.downloads.approve(plan.token, [h.files[1].id]), /Review/)
  const [offer] = await h.downloads.discover(h.owner)
  assert.equal(offer.count, 1)
  assert.equal(offer.bytes, 1048576)
  const next = await h.review()
  await h.downloads.approve(next.token, [h.files[1].id])
  assert.deepEqual(await h.downloads.discover(h.owner), [])
  assert.deepEqual((await h.review()).files, [])
  assert.deepEqual(h.state.bodies, [0, 1])
})

for (const reason of ['other account', 'same account new login', 'revision', 'new size', 'root', 'disk full',
  'offline', 'unreviewed ID', 'empty selection', 'duplicate selection', 'local edit']) {
  test('fail closed before any file request on ' + reason, async t => {
    const h = await harness(t, reason === 'disk full' ? { space: async () => { throw Error('Disk full') } } : {})
    const plan = await h.review()
    let ids = [h.files[0].id]
    if (reason === 'other account') h.state.owner = randomUUID()
    if (reason === 'same account new login') h.state.epoch++
    if (reason === 'revision') h.project.revision++
    if (reason === 'new size') h.files[0].size++
    if (reason === 'root') h.state.root = h.dir
    if (reason === 'offline') h.state.offline = true
    if (reason === 'unreviewed ID') ids = [randomUUID()]
    if (reason === 'empty selection') ids = []
    if (reason === 'duplicate selection') ids.push(ids[0])
    if (reason === 'local edit') {
      await io.mkdir(join(h.root, 'assets/images'))
      await io.writeFile(join(h.root, h.files[0].path), 'edit')
    }
    await assert.rejects(h.downloads.approve(plan.token, ids))
    assert.deepEqual(h.state.bodies, [])
  })
}

test('a new view can rejoin a partial body without approving or reading it twice', async t => {
  const h = await harness(t)
  const { token } = await h.review()
  assert.deepEqual(h.downloads.list(h.owner), [])
  let stream
  h.state.response = () => new Response(new ReadableStream({
    start(controller) {
      stream = controller
      controller.enqueue(h.payloads[1].subarray(0, 262144))
    },
  }))
  const started = Promise.withResolvers()
  h.state.onProgress = event => { if (event.items[0]?.received) started.resolve() }
  const task = h.downloads.approve(token, [h.files[1].id])
  await started.promise
  h.downloads.dismiss(h.owner, token)
  const [current] = h.downloads.list(h.owner)
  assert.equal(current.received, 262144)
  assert.equal(current.totalBytes, 1048576)
  assert.equal(current.bytes, 0)
  assert.equal(current.count, 0)
  assert.equal(current.path, h.files[1].path)
  assert.equal(current.status, 'running')
  assert.throws(() => h.downloads.list(randomUUID()), /account changed/)
  assert.deepEqual(await io.readdir(join(h.root, 'assets')), [])
  stream.enqueue(h.payloads[1].subarray(262144))
  stream.close()
  assert.deepEqual(await task, { count: 1, bytes: 1048576 })
  assert.deepEqual(h.state.bodies, [1])
  assert.equal(h.downloads.list(h.owner)[0].status, 'completed')
  h.downloads.dismiss(h.owner, token)
  assert.deepEqual(h.downloads.list(h.owner), [])
  assert.deepEqual(h.state.progress.at(-1).items, [])
})

for (const mode of ['cancel', 'sign out']) {
  test(mode + ' aborts a partially received stream without publishing the file', async t => {
    const h = await harness(t)
    const { token } = await h.review()
    h.state.response = (index, signal) => new Response(new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
        controller.enqueue(h.payloads[index].subarray(0, 8192))
      },
    }))
    h.state.onProgress = ({ items }) => {
      if (items[0]?.received !== 8192) return
      if (mode === 'cancel') h.downloads.cancel(token)
      else { h.state.epoch++; h.downloads.invalidate() }
    }
    await assert.rejects(h.downloads.approve(token, [h.files[0].id]), /cancelled/)
    const results = h.downloads.list(h.owner)
    if (mode === 'cancel') {
      assert.equal(results[0].status, 'cancelled')
      assert.equal(results[0].bytes, 0)
    } else assert.deepEqual(results, [])
    assert.deepEqual(await io.readdir(join(h.root, 'assets')), [])
  })
}

test('unknown sizes remain indeterminate and a new login cannot see the previous result', async t => {
  const h = await harness(t)
  delete h.files[0].size
  const { token } = await h.review()
  await h.downloads.approve(token, h.files.map(file => file.id))
  const items = h.state.progress.map(event => event.items[0])
  assert.ok(items.every(item => item.totalBytes === null))
  assert.ok(items.some(item => item.count === 1 && item.bytes === 524288 && item.received === 1572864))
  assert.equal(items.at(-1).bytes, 1572864)
  h.state.epoch++
  assert.deepEqual(h.downloads.list(h.owner), [])
  h.downloads.invalidate()
  assert.deepEqual(h.state.progress.at(-1).items, [])
})

for (const interrupt of ['cancel', 'late login', 'changed bytes']) {
  test('no partial publication on ' + interrupt + ', verified first file survives', async t => {
    const h = await harness(t)
    const plan = await h.review()
    h.state.onRead = async index => {
      if (index !== 1) return
      if (interrupt === 'cancel') h.downloads.cancel(plan.token)
      if (interrupt === 'late login') h.state.epoch++
      if (interrupt === 'changed bytes') h.payloads[1][0]++
    }
    await assert.rejects(h.downloads.approve(plan.token, h.files.map(file => file.id)))
    const [result] = h.downloads.list(h.owner)
    if (interrupt === 'late login') assert.equal(result, undefined)
    else {
      assert.equal(result.status, interrupt === 'cancel' ? 'cancelled' : 'failed')
      assert.equal(result.bytes, 524288)
      assert.equal(result.received, result.bytes)
      assert.equal(result.count, 1)
    }
    assert.deepEqual(await io.readdir(join(h.root, 'assets/images')), ['image-0.png'])
    assert.deepEqual((await h.review()).files.map(file => file.id), [h.files[1].id])
  })
}

test('single-asset picker, unknown size and legacy conflict require a deliberate separate copy', async t => {
  const h = await harness(t)
  const file = h.files[0]
  await io.mkdir(join(h.root, 'assets/images'))
  await io.writeFile(join(h.root, file.path), 'manual')
  delete file.hash
  delete file.size
  const plan = await h.downloads.review(h.owner, h.projectId, h.key, { id: file.id, folder: 'assets/images' })
  assert.equal(plan.files.length, 1)
  assert.equal(plan.files[0].action, 'unverified')
  assert.equal(plan.files[0].size, null)
  assert.deepEqual(h.state.bodies, [])
  await h.downloads.approve(plan.token, [file.id])
  assert.equal((await readLocal(h.root, file.path)).toString(), 'manual')
  assert.deepEqual(await readLocal(h.root, plan.files[0].path), h.payloads[0])
})

test('linked update requires a new plan and preserves a subsequent manual edit', async t => {
  const h = await harness(t)
  await h.downloads.approve((await h.review()).token, [h.files[0].id])
  h.payloads[0][1]++
  h.files[0].hash = hash(h.payloads[0])
  h.project.revision++
  assert.equal((await h.review()).files[0].action, 'update')
  await io.writeFile(join(h.root, h.files[0].path), 'manual')
  const plan = await h.review()
  assert.equal(plan.files[0].action, 'conflict')
  await h.downloads.approve(plan.token, [h.files[0].id])
  assert.equal((await readLocal(h.root, h.files[0].path)).toString(), 'manual')
  assert.deepEqual(await readLocal(h.root, plan.files[0].path), h.payloads[0])
})
