const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const test = require('node:test')
const { searchHub } = require('../search.cjs')
const { desktopAccount } = require('../account.cjs')

const owner = randomUUID()
const projectId = randomUUID()
const assetId = randomUUID()
const date = '2026-02-18T12:00:00.000Z'
const project = { projectId, name: 'İstanbul', favorite: true, modes: ['2d'], size: 512,
  revision: 6, assetCount: 1, createdAt: date, updatedAt: date }
const asset = { ...project, projectName: project.name, assetId, name: 'Lögo?.png', kind: 'images', path: 'assets/raw/Lögo?.png' }

/** Build a minimal account double without granting arbitrary network access. */
function fixture() {
  const calls = []
  const profile = { id: owner }
  const account = {
    state: () => ({ profile }),
    async request(path, { signal }, expected) {
      assert.equal(expected, owner)
      assert.ok(signal instanceof AbortSignal)
      const url = new URL(path, 'https://example.test')
      calls.push(url)
      const row = url.pathname === '/search/projects' ? project : asset
      return Response.json({ data: { items: [{ ...row, userId: 'private', hash: 'private' }], more: true,
        page: Number(url.searchParams.get('page')), limit: Number(url.searchParams.get('limit')) } })
    },
  }
  return { calls, profile, account }
}

test('overview queries both signed-in collections with small pages and never returns internal fields', async () => {
  const { account, calls } = fixture()
  const result = await searchHub(account, owner, 'all', { q: ' İstanbul & 3D ', favorite: 'false' }, 1)
  assert.deepEqual(calls.map(url => url.pathname), ['/search/projects', '/search/assets'])
  for (const url of calls) assert.deepEqual(Object.fromEntries(url.searchParams),
    { page: '1', limit: '5', q: 'İstanbul & 3D', favorite: 'false' })
  assert.deepEqual(result.projects.items, [project])
  assert.equal(result.assets.items[0].path, asset.path)
  assert.equal(result.assets.more, true)
  assert.ok(!JSON.stringify(result).includes('private'))
})

test('asset filters preserve paths, byte bounds and literal punctuation across inclusive UTC dates', async () => {
  const { account, calls } = fixture()
  const filters = { projectId, assetId, name: 'logo*?', projectName: 'İstanbul', mode: '2d',
    extension: '.PnG', kind: 'images', path: 'assets/Yeşil & Mavi/#1', sort: 'size', direction: 'asc',
    createdFrom: '2024-02-29', createdTo: '2024-02-29', minBytes: 0, maxBytes: 512 }
  const result = await searchHub(account, owner, 'assets', filters, 399)
  assert.equal(result.projects, undefined)
  assert.deepEqual(calls.map(url => url.pathname), ['/search/assets'])
  assert.deepEqual(Object.fromEntries(calls[0].searchParams), { ...filters, page: '399', limit: '25',
    extension: 'png', minBytes: '0', maxBytes: '512', createdFrom: '2024-02-29T00:00:00.000Z', createdTo: '2024-02-29T23:59:59.999Z' })
})

test('rejects invalid scopes, cross-collection fields, owner overrides, DSL and out-of-window pages before I/O', async () => {
  const { account, calls } = fixture()
  for (const [scope, filters, page] of [
    ['users', {}], ['../cms', {}], ['projects', { kind: 'images' }], ['all', { assetId }],
    ['assets', { userId: owner }], ['assets', { query: { match_all: {} } }], ['projects', { limit: 1000 }],
    ['assets', { minBytes: -1 }], ['assets', { minBytes: 2, maxBytes: 1 }], ['assets', { maxBytes: 0.5 }],
    ['assets', { projectId: 'x' }], ['assets', { assetId: 'x' }], ['assets', { name: ['logo'] }],
    ['assets', { kind: 'constructor' }], ['assets', { path: 'a'.repeat(769) }], ['assets', { extension: '..png' }],
    ['all', { q: 'a b c d e f g h i' }], ['all', { q: 'a\nb' }], ['all', { updatedFrom: '2025-02-29' }],
    ['all', { updatedFrom: '2026-11-13', updatedTo: '2026-11-12' }], ['all', {}, 2], ['assets', {}, 400],
  ]) assert.ok((await searchHub(account, owner, scope, filters, page ?? 1)).error)
  assert.equal(calls.length, 0)
})

test('account changes before dispatch or while decoding a result cannot expose stale results', async () => {
  const { account, profile, calls } = fixture()
  await assert.rejects(searchHub(account, randomUUID(), 'projects', {}, 1), /Sign in/)
  assert.equal(calls.length, 0)
  const pending = searchHub(account, owner, 'projects', {}, 1)
  profile.id = randomUUID()
  await assert.rejects(pending, /account changed/)
  profile.id = undefined
  await assert.rejects(searchHub(account, undefined, 'assets', {}, 1), /Sign in/)
})

test('malformed or mismatched results cannot become import targets', async () => {
  const { account } = fixture()
  for (const bad of [{ page: 2 }, { limit: 50 }, { more: 'false' }, { items: [{ ...asset, assetId: '../bad' }] },
    { items: [{ ...asset, revision: 0 }] }, { items: [{ ...asset, projectId: 'not a project' }] }]) {
    account.request = async () => Response.json({ data: { page: 1, limit: 25, more: false, items: [], ...bad } })
    await assert.rejects(searchHub(account, owner, 'assets', {}, 1), /Invalid/)
  }
})

test('the account adapter only permits the two explicit Hub search routes', async () => {
  const account = desktopAccount({ profile: '.', safeStorage: { isEncryptionAvailable: () => false } })
  for (const path of ['/search/users?q=a', '/search/assets/extra?q=a', '/search/projects/../users', '/cms/search/assets']) {
    await assert.rejects(account.request(path), /Invalid Hub resource/)
  }
  for (const path of ['/search/assets?page=1', '/search/projects?page=1']) {
    await assert.rejects(account.request(path), /Sign in/)
  }
  account.stop()
})
