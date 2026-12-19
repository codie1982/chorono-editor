const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtemp, readFile, mkdir, realpath, rm, writeFile, readdir } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { registerHub } = require('../ipc.cjs')
const { hash } = require('../sync-files.cjs')
const { withSourceInfo, describeDocument } = require('../../project/document.cjs')

const image = { format: 'chorono-image', version: 1, document: { id: 'paint', frames: ['a'], layers: [] }, assets: [] }
const model = { kind: '3d', id: 'stage', name: 'Stage', version: 1, model3d: { render: {} } }
const scene = { formatVersion: '1.0.0', composition: { id: 'main' }, layers: [], timelines: [], assets: [] }

/** Exercise the native IPC handlers, session restore and actual filesystem
 * without opening the system keychain or contacting a real account. */
async function library(t, source) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'chorono-library-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const user = randomUUID(), key = 'c'.repeat(64), projectId = randomUUID(), assetId = randomUUID()
  const bytes = Buffer.from(JSON.stringify(source))
  const project = { id: projectId, revision: 1, name: 'Example', exampleAssetId: assetId,
    assets: [{ id: assetId, path: 'assets/raw/sample.json', size: bytes.length, hash: hash(bytes) }] }
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'chorono-hub-session'), JSON.stringify({ refresh: 'er.fixture', user }))
  const state = { bodies: 0, choice: 1, prompts: [] }
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname
    if (path.endsWith('/refresh')) return Response.json({ access_token: 'fixture', expires_in: 900 })
    if (path.endsWith('/me')) return Response.json({ data: { id: user } })
    if (path.endsWith('/projects/' + projectId)) return Response.json({ data: project })
    if (path.endsWith('/assets/' + assetId)) { state.bodies++; return new Response(bytes) }
    if (path.endsWith('/revoke')) return new Response(null, { status: 204 })
    throw Error('Unexpected request: ' + path)
  })
  const origin = 'https://editor.local'
  const events = []
  const contents = { mainFrame: { url: origin }, isDestroyed: () => false,
    send(channel, value) { if (channel === 'chorono:hub-download') events.push(value) } }
  let invoke
  registerHub({
    profile: root, origin,
    ipcMain: { handle: (_, handler) => { invoke = (...args) => handler({ sender: contents, senderFrame: contents.mainFrame }, ...args) }, removeHandler() {} },
    window: { webContents: contents, once: (_name, close) => t.after(close) },
    safeStorage: { isEncryptionAvailable: () => true, encryptString: text => Buffer.from(text), decryptString: data => data.toString() },
    projects: { cards: async () => [{ key, id: projectId, available: true }], revealProject: async () => root },
    dialog: { async showMessageBox(_, options) {
      state.prompts.push(options)
      if (state.change) project.revision++
      return { response: state.choice }
    } },
  })
  assert.equal((await invoke('status')).profile.id, user)
  const selection = { collection: 'examples', slug: 'test', variant: 'default', projectId }
  return { state, root, bytes, invoke, user, projectId, key, events, open: () => invoke('loadExample', selection),
    copy: () => invoke('importExample', key, selection, 'assets/raw') }
}

test('approved project asset progress survives a new IPC read until dismissed', async t => {
  const { invoke, user, projectId, key, events, state, bytes, root } = await library(t, scene)
  const plan = await invoke('reviewDownloads', user, projectId, key)
  assert.deepEqual(await invoke('listDownloads', user), [])
  assert.equal(state.bodies, 0)
  await invoke('approveDownloads', plan.token, [plan.files[0].id])
  assert.equal(state.bodies, 1)
  const items = await invoke('listDownloads', user)
  assert.deepEqual(events.at(-1), { owner: user, items })
  assert.equal(items[0].status, 'completed')
  assert.equal(items[0].bytes, bytes.length)
  assert.ok(events.some(event => event.items[0].received === bytes.length && !event.items[0].count))
  assert.deepEqual(await readFile(join(root, plan.files[0].path)), bytes)
  await invoke('dismissDownload', user, plan.token)
  assert.deepEqual(events.at(-1), { owner: user, items: [] })
  assert.deepEqual(await invoke('listDownloads', user), [])
})

for (const [kind, input] of [['image', image], ['2d', scene], ['3d', model]]) {
  test('confirmed ' + kind + ' source resolves actual destination, reopens and preserves edits', async t => {
    const h = await library(t, withSourceInfo(input, '0.6.3'))
    assert.equal(await h.copy(), null)
    assert.equal(await h.open(), null)
    assert.equal(h.state.bodies, 0)
    assert.deepEqual(await readdir(join(h.root, 'assets')), [])
    assert.equal(h.state.prompts[0].cancelId, 1)
    assert.ok(h.state.prompts[0].detail.includes(h.bytes.length.toLocaleString('en')))
    h.state.choice = 0
    const file = await h.copy()
    assert.ok(file.startsWith('assets/' + kind + '/other/'))
    assert.equal(await h.copy(), file)
    assert.equal((await readdir(join(h.root, 'assets', kind, 'other'))).length, 1)
    assert.deepEqual(await readFile(join(h.root, file)), h.bytes)
    assert.equal(describeDocument(JSON.parse((await h.open()).json)).start.kind, kind)
    await writeFile(join(h.root, file), 'user edit')
    await assert.rejects(h.copy(), /local example has changed/)
    assert.equal(await readFile(join(h.root, file), 'utf8'), 'user edit')
  })
}

test('a changed example revision invalidates consent before download', async t => {
  const h = await library(t, scene)
  h.state.choice = 0
  h.state.change = true
  await assert.rejects(h.open(), /changed/)
  assert.equal(h.state.bodies, 0)
})

test('a conflicting mode does not write a file', async t => {
  const h = await library(t, { ...scene, choronoSource: { kind: '3d', version: 1 } })
  h.state.choice = 0
  await assert.rejects(h.copy(), /conflict/)
  assert.deepEqual(await readdir(join(h.root, 'assets')), [])
})

test('multi-document library project routes by its saved start and retains every document', async t => {
  const source = withSourceInfo({ ...scene, mode: '2danimation', projectModelScenes: [model] }, '0.6.3',
    { kind: '3d', id: model.id })
  const h = await library(t, source)
  h.state.choice = 0
  const saved = await h.copy()
  assert.ok(saved.startsWith('assets/3d/other/'))
  assert.deepEqual(JSON.parse(await readFile(join(h.root, saved), 'utf8')), source)
})
