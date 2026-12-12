const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createExampleCatalog } = require('./catalog.cjs')
const { createExampleLaunchQueue } = require('./launchQueue.cjs')
const { exampleArgument, parseExampleLink, selection } = require('./protocol.cjs')

const uri = 'chorono://open-example/style-animations/small-wins?v=1&variant=portrait'
const attempt = '7ec38a0d17cae49f6854e2ba130f2ac5'
const linked = uri + '&attempt=' + attempt
const selectionOf = { collection: 'style-animations', slug: 'small-wins', variant: 'portrait' }

test('v1 accepts a direct or tracked link independently of argument and query ordering', () => {
  assert.deepEqual(parseExampleLink(uri), selectionOf)
  assert.deepEqual(parseExampleLink(linked), { ...selectionOf, attempt })
  assert.deepEqual(parseExampleLink(uri.replace('v=1&variant=portrait', 'variant=portrait&v=1')), selectionOf)
  assert.equal(exampleArgument(['Chorono Editor', linked, '--flag']), linked)
  assert.equal(exampleArgument(['Chorono Editor', '--flag']), undefined)
  assert.throws(() => exampleArgument([uri, linked]), /one Chorono/)
})

test('v1 rejects normalization, extra credentials and ambiguous action inputs', () => {
  for (const bad of [
    uri.replace('small-wins', '..'),
    uri.replace('small-wins', '%2e%2e'),
    uri.replace('small-wins', 'small-wins/'),
    uri.replace('open-example', 'user@open-example'),
    uri.replace('open-example', 'open-example:9'),
    uri.replace('open-example', 'open-other'),
    uri.replace('/small-wins', '\\small-wins'),
    uri.replace('portrait', 'PortRait'),
    uri.replace('v=1', 'v=2'),
    uri + '&v=1',
    uri + '&url=https',
    uri + '#fragment',
    uri + '\n',
    uri + '&attempt=short',
    uri + '&long=' + 'a'.repeat(1100),
  ]) assert.throws(() => parseExampleLink(bad), /Chorono|example/)
  assert.throws(() => selection({ ...selectionOf, slug: 'small-wins\n' }), /invalid/)
})

test('queues a cold launch exactly once and keeps the update guard through renderer completion', async () => {
  let released
  let confirmations = 0
  let notifications = 0
  const queue = createExampleLaunchQueue({
    accept: () => { confirmations++; return new Promise(resolve => { released = resolve }) },
    notify: () => { notifications++ },
    report: error => assert.fail(error),
  })
  const pending = queue.receive(linked)
  await queue.receive(linked)
  assert.equal(confirmations, 1)
  assert.equal(queue.busy(), true)
  assert.equal(queue.take(), null)
  released(true)
  await pending
  assert.equal(notifications, 1)
  assert.deepEqual(queue.take(), selectionOf)
  assert.equal(queue.take(), null)
  assert.equal(queue.busy(), true)
  queue.finish()
  await queue.receive(linked)
  assert.equal(queue.busy(), false)
  assert.equal(confirmations, 1)
})

test('server fallback wins without opening a document and missing registrations can be retried', async () => {
  const responses = [404, 204, 409]
  const observed = []
  const catalog = createExampleCatalog(async (url, init) => {
    observed.push({ url, body: JSON.parse(init.body) })
    return new Response(null, { status: responses.shift() })
  })
  assert.equal(await catalog.accept({ ...selectionOf, attempt }), true)
  assert.equal(observed.length, 2)
  assert.equal(observed[0].url, 'https://api.chorono.com/api/v1/example-launches/' + attempt + '/accept')
  assert.deepEqual(observed[0].body, { v: 1, ...selectionOf })
  const queue = createExampleLaunchQueue({ accept: catalog.accept, notify: () => assert.fail(), report: error => assert.fail(error) })
  await queue.receive(linked)
  assert.equal(queue.take(), null)
  assert.equal(queue.busy(), false)
})

function fixture(width, height) {
  return JSON.stringify({ formatVersion: '1.0.0', composition: { width, height, durationMs: 6000, frameRate: 30 }, layers: [], timelines: [] })
}

test('opens the exact published variant and limits requests to the fixed API and project host', async () => {
  const portrait = fixture(1080, 1920)
  const landscape = fixture(1920, 1080)
  const { collection, slug } = selectionOf
  const id = index => '5b277f7a-984d-416b-9148-00000000000' + index
  const media = (value, index) => ({
    id: id(index), size: Buffer.byteLength(value),
    url: 'https://cdn.chorono.com/animation-media/' + collection + '/' + slug + '/json/' + id(index),
  })
  const item = {
    collection, slug, title: 'Small Wins', description: 'Kinetic typography',
    variants: [
      { key: 'landscape', label: '16:9', project: media(landscape, 1) },
      { key: 'portrait', label: '9:16', project: media(portrait, 2) },
      { key: 'external', label: 'External', project: { ...media(portrait, 2), url: 'https://example.com/scene.json' } },
    ],
  }
  const catalog = createExampleCatalog(async (url, init) => {
    assert.equal(init.redirect, 'error')
    if (url === item.variants[0].project.url) return new Response(landscape, { headers: { 'content-type': 'application/json' } })
    if (url === item.variants[1].project.url) return new Response(portrait, { headers: { 'content-type': 'application/json' } })
    assert.equal(url, 'https://api.chorono.com/api/v1/animation-samples/' + collection + '/' + slug)
    return Response.json({ data: { item } })
  })
  assert.deepEqual((await catalog.inspect(collection, slug)).variants.map(variant => variant.key), ['landscape', 'portrait'])
  assert.equal((await catalog.load(selectionOf)).json, portrait)
  assert.equal((await catalog.load({ ...selectionOf, variant: 'landscape' })).json, landscape)
  await assert.rejects(() => catalog.load({ ...selectionOf, variant: 'external' }), /no longer available/)
})

test('serves Hub collection metadata alongside the public example catalog', async () => {
  const collection = { slug: 'style-animations', name: 'Style', title: 'Style animations', description: 'Published examples' }
  const card = {
    collection: collection.slug, slug: 'small-wins', title: 'Small Wins', description: 'Kinetic typography',
    cover: { src: '/media/cover.webp' }, secondaryCollections: ['skills', 'skills'], hasProject: true,
  }
  const requests = []
  const fetcher = async url => {
    requests.push(url)
    if (url.endsWith('/collections')) return Response.json({ data: { collections: [collection] } })
    return Response.json({ data: { items: [card], total: 80 } })
  }
  const examples = createExampleCatalog(fetcher)
  const hub = createExampleCatalog(fetcher, { pageSize: 100 })
  assert.deepEqual(await hub.collections(), [collection])
  assert.equal((await examples.list(1)).more, true)
  const result = await hub.list(1)
  assert.equal(result.more, false)
  assert.equal(result.items[0].cover, 'https://www.chorono.com/media/cover.webp')
  assert.equal(result.items[0].path, '/animations/style-animations/small-wins')
  assert.equal(result.items[0].importable, true)
  assert.deepEqual(result.items[0].secondaryCollections, ['skills'])
  assert.deepEqual(requests.map(url => new URL(url).search), ['', '?page=1&pageSize=24', '?page=1&pageSize=100'])
})
