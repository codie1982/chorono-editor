const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { mkdtemp, rm, symlink, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { ENTRY, ORIGIN, gameResourceName, gameResponse, readGamePackage } = require('./package.cjs')

/** Calculate the SRI value independently of the native package reader. */
function digest(value) { return `sha256-${createHash('sha256').update(value).digest('base64')}` }

/** Reconstruct the manifest contract. The legacy fixture has a minimal
 * module exporting ABI 1. Players 4 through 28 use ABI 2. */
function fixture(name = 'Valley Gate', runtimeVersion = 2) {
  const script = 'document.title = "Ready";'
  const content = JSON.stringify({ version: 1, id: 'valley', project: { games: [{ id: 'valley', name }] } })
  const manifest = { version: 1, runtimeVersion, contentIntegrity: digest(content), runtimeIntegrity: digest(script) }
  const wasm = runtimeVersion === 3 ? Buffer.from('0061736d010000000105016000017f030201000707010361626900000a0601040041010b', 'hex')
    : runtimeVersion >= 4 && runtimeVersion <= 28 ? readFileSync(join(__dirname, '../../../public/game/chorono-behavior.wasm')) : undefined
  if (wasm) {
    const version = runtimeVersion === 3 ? 1 : 2
    manifest.behavior = { programVersion: version, registryVersion: runtimeVersion >= 27 ? 11 : runtimeVersion >= 26 ? 10 : runtimeVersion >= 24 ? 9 : runtimeVersion >= 23 ? 8 : runtimeVersion >= 21 ? 7 : runtimeVersion >= 20 ? 6 : runtimeVersion >= 19 ? 5 : runtimeVersion >= 18 ? 4 : runtimeVersion >= 14 ? 3 : version,
      abiVersion: version, wasmIntegrity: digest(wasm) }
  }
  const html = `<script type="module" src="./game.js" integrity="${manifest.runtimeIntegrity}"></script>`
  return { 'index.html': html, 'manifest.json': JSON.stringify({ ...manifest, indexIntegrity: digest(html) }), 'game.js': script,
    'game.json': content, ...(wasm && { 'behavior.wasm': wasm }) }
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

test('still opens Player 1–27 packages and rejects unrecognized runtime versions', async () => {
  for (let player = 1; player <= 27; player++) {
    await withPackage(fixture('Legacy game', player), async root => {
      assert.equal((await readGamePackage(root)).name, 'Legacy game')
    })
  }
  await withPackage(fixture('Future game', 29), async root => {
    await assert.rejects(readGamePackage(root), /runtime version/)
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

test('Player 1 and 2 keep the legacy CSP and omit the behavior resource', async () => {
  const files = fixture()
  await withPackage(files, async root => {
    const loaded = await readGamePackage(root)
    assert.equal(gameResourceName(ENTRY), 'index.html')
    for (const url of [
      `${ORIGIN}/`, `${ORIGIN}/%67ame.js`, `${ORIGIN}/nested/../game.js`, `${ORIGIN}/game.js?x=1`,
      `${ORIGIN}/game.js#fragment`, `${ORIGIN}/package.json`, `${ORIGIN}/__proto__`,
      `${ORIGIN}/%62ehavior.wasm`, `${ORIGIN}/behavior.wasm?x=1`,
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
    assert.match(response.headers.get('Content-Security-Policy'), /script-src 'self';/)
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    const head = gameResponse({ method: 'HEAD', url: `${ORIGIN}/game.js` }, loaded.files)
    assert.equal(head.headers.get('Content-Length'), String(Buffer.byteLength(files['game.js'])))
    assert.equal(await head.text(), '')
    assert.equal(gameResponse({ method: 'POST', url: ENTRY }, loaded.files).status, 405)
    assert.equal(gameResponse({ method: 'GET', url: `${ORIGIN}/behavior.wasm` }, loaded.files).status, 404)
  })
})

for (const version of [26, 27, 28]) test(`serves the exact Player ${version} module bytes and scopes WASM compilation to its package policy`, async () => {
  const files = fixture('Behavior game', version)
  await withPackage(files, async root => {
    const loaded = await readGamePackage(root)
    const url = `${ORIGIN}/behavior.wasm`
    assert.equal(gameResourceName(url), 'behavior.wasm')
    assert.deepEqual(Object.keys(loaded.files).sort(), Object.keys(files).sort())
    const body = gameResponse({ method: 'GET', url }, loaded.files)
    assert.equal(body.status, 200)
    assert.equal(body.headers.get('Content-Type'), 'application/wasm')
    assert.deepEqual(Buffer.from(await body.arrayBuffer()), files['behavior.wasm'])
    const head = gameResponse({ method: 'HEAD', url }, loaded.files)
    assert.equal(head.headers.get('Content-Length'), String(files['behavior.wasm'].length))
    assert.equal(await head.text(), '')
    const policy = gameResponse({ method: 'GET', url: ENTRY }, loaded.files).headers.get('Content-Security-Policy')
    assert.match(policy, /script-src 'self' 'wasm-unsafe-eval';/)
    assert.doesNotMatch(policy, /'unsafe-eval'/)
  })
})

test('rejects missing, extra, corrupted and incompatible Player 16 resources', async () => {
  const files = fixture('Behavior game', 16)
  await withPackage(files, async root => {
    const wasmPath = join(root, 'behavior.wasm')
    const manifestPath = join(root, 'manifest.json')
    const manifest = JSON.parse(files['manifest.json'])
    await rm(wasmPath)
    await assert.rejects(readGamePackage(root), /five-file/)
    const broken = Buffer.from('not a WebAssembly module')
    await writeFile(wasmPath, broken)
    await assert.rejects(readGamePackage(root), /WASM integrity/)
    await writeFile(manifestPath, JSON.stringify({ ...manifest, behavior: { ...manifest.behavior, wasmIntegrity: digest(broken) } }))
    await assert.rejects(readGamePackage(root), /Invalid game behavior WASM module/)
    await writeFile(wasmPath, files['behavior.wasm'])
    for (const [field, version] of [['programVersion', 1], ['registryVersion', 2], ['abiVersion', 1]]) {
      await writeFile(manifestPath, JSON.stringify({ ...manifest, behavior: { ...manifest.behavior, [field]: version } }))
      await assert.rejects(readGamePackage(root), /program, registry or WASM ABI version/)
    }
    await writeFile(manifestPath, files['manifest.json'])
    await writeFile(join(root, 'extra.wasm'), files['behavior.wasm'])
    await assert.rejects(readGamePackage(root), /five-file/)
  })
  await withPackage({ ...fixture(), 'behavior.wasm': files['behavior.wasm'] }, async root => {
    await assert.rejects(readGamePackage(root), /four-file/)
  })
})
