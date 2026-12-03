const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtemp, rm, symlink, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { ENTRY, ORIGIN, gameResourceName, gameResponse, readGamePackage } = require('./package.cjs')

/** Reconstruct the current web export contract with independent SHA-256 fixtures. */
function fixture(name = 'Valley Gate') {
  const script = 'document.title = "Ready";'
  const content = JSON.stringify({ version: 1, id: 'valley', project: { games: [{ id: 'valley', name }] } })
  const digest = value => `sha256-${createHash('sha256').update(value).digest('base64')}`
  const manifest = { version: 1, runtimeVersion: 1, contentIntegrity: digest(content), runtimeIntegrity: digest(script) }
  const html = `<script type="module" src="./game.js" integrity="${manifest.runtimeIntegrity}"></script>`
  return { 'index.html': html, 'manifest.json': JSON.stringify({ ...manifest, indexIntegrity: digest(html) }), 'game.js': script, 'game.json': content }
}

/** Operate on a temporary extracted folder, leaving builds and inputs intact. */
async function withPackage(files, work) {
  const root = await mkdtemp(join(tmpdir(), 'chorono-game-package-'))
  try {
    await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(join(root, name), bytes)))
    await work(root)
  } finally { await rm(root, { recursive: true, force: true }) }
}

test('reads all four exact bytes and keeps the same identity across renamed builds', async () => {
  const files = fixture()
  await withPackage(files, async root => {
    const initial = await readGamePackage(root)
    assert.deepEqual(Object.fromEntries(Object.entries(initial.files).map(([name, bytes]) => [name, bytes.toString()])), files)
    assert.match(initial.identity, /^[a-f0-9]{20}$/)
    assert.equal(initial.name, 'Valley Gate')
    await withPackage(fixture('Valley Revisited'), async renamed => {
      const updated = await readGamePackage(renamed)
      assert.equal(updated.identity, initial.identity)
      assert.notEqual(updated.artifact, initial.artifact)
    })
  })
})

test('rejects tampered content/runtime/entry, unpinned scripts, extra files and file links', async () => {
  const files = fixture()
  await withPackage(files, async root => {
    for (const [name, error] of [['game.json', /content integrity/], ['game.js', /runtime integrity/], ['index.html', /entry integrity/]]) {
      await writeFile(join(root, name), files[name] + 'changed')
      await assert.rejects(readGamePackage(root), error)
      await writeFile(join(root, name), files[name])
    }
    const { indexIntegrity, ...legacy } = JSON.parse(files['manifest.json'])
    assert.ok(indexIntegrity)
    await writeFile(join(root, 'manifest.json'), JSON.stringify(legacy))
    assert.equal((await readGamePackage(root)).name, 'Valley Gate')
    await writeFile(join(root, 'index.html'), files['index.html'] + '<script>window.test = 1</script>')
    await assert.rejects(readGamePackage(root), /pinned runtime/)
    await writeFile(join(root, 'index.html'), files['index.html'])
    await writeFile(join(root, 'extra.js'), 'extra')
    await assert.rejects(readGamePackage(root), /four-file/)
    await rm(join(root, 'extra.js'))
    await rm(join(root, 'game.js'))
    await symlink(join(root, 'index.html'), join(root, 'game.js'))
    await assert.rejects(readGamePackage(root), /four-file/)
  })
})

test('protocol serves only the four literal paths with CSP, HEAD and no write methods', async () => {
  const files = fixture()
  await withPackage(files, async root => {
    const loaded = await readGamePackage(root)
    assert.equal(gameResourceName(ENTRY), 'index.html')
    for (const url of [
      `${ORIGIN}/`, `${ORIGIN}/%67ame.js`, `${ORIGIN}/nested/../game.js`, `${ORIGIN}/game.js?x=1`,
      `${ORIGIN}/game.js#fragment`, `${ORIGIN}/package.json`, `${ORIGIN}/__proto__`,
      `${ORIGIN}.other/game.js`, 'chorono-game://a@player/game.js', 'file:///etc/passwd',
    ]) {
      assert.equal(gameResourceName(url), undefined, url)
      assert.equal(gameResponse({ method: 'GET', url }, loaded.files).status, 404, url)
    }
    const response = gameResponse({ method: 'GET', url: ENTRY }, loaded.files)
    assert.equal(response.status, 200)
    assert.equal(await response.text(), files['index.html'])
    assert.match(response.headers.get('Content-Security-Policy'), /default-src 'none'/)
    assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/)
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    const head = gameResponse({ method: 'HEAD', url: `${ORIGIN}/game.js` }, loaded.files)
    assert.equal(head.headers.get('Content-Length'), String(Buffer.byteLength(files['game.js'])))
    assert.equal(await head.text(), '')
    assert.equal(gameResponse({ method: 'POST', url: ENTRY }, loaded.files).status, 405)
  })
})
