import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { chromium, _electron } from 'playwright'

const windows = process.platform === 'win32'
// Match the signed bootstrap package and diagnostic feed to the requested CI run.
const channel = process.argv[3]
assert.ok(channel === 'stable' || channel === 'beta', 'Expected a stable or beta update check.')
const [bootstrapVersion, expectedVersion] = channel === 'stable'
  ? ['0.6.2', '0.6.3']
  : windows ? ['0.6.1-beta.3', '0.6.1-beta.4'] : ['0.6.1-beta.1', '0.6.1-beta.2']
const run = promisify(execFile)
const profile = await realpath(await mkdtemp(join(tmpdir(), 'chorono-live-update-')))
const executable = resolve(process.argv[2])
const environment = { ...process.env, CHORONO_ANALYTICS_DISABLED: '1' }
delete environment.CHORONO_DESKTOP_SMOKE_PORT
delete environment.CHORONO_DEV_MODE
const args = ['--user-data-dir=' + profile, ...(windows ? [] : ['--no-sandbox'])]
const modes = 'nav[aria-label="Editor mode"]'

/** Wait for a condition that may be unavailable during a native restart. */
async function waitFor(label, predicate, maxWaitMs = 180_000) {
  const deadline = Date.now() + maxWaitMs
  let last
  while (Date.now() < deadline) {
    try {
      const result = await predicate()
      if (result) return result
    } catch (error) { last = error }
    await delay(1_500)
  }
  throw new Error(label, { cause: last })
}

/** Select a loopback debugging port on the isolated test runner. */
async function unusedPort() {
  const listener = createServer()
  return new Promise((done, fail) => {
    listener.on('error', fail)
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address()
      listener.close(error => error ? fail(error) : done(port))
    })
  })
}

let installedProfile
let pendingPath
const initial = await _electron.launch({ executablePath: executable, args, env: environment, timeout: 90_000 })
try {
  const page = await initial.firstWindow({ timeout: 60_000 })
  await page.locator(modes).waitFor()
  assert.equal(await initial.evaluate(({ app }) => app.getVersion()), bootstrapVersion)
  const state = await waitFor('The background update did not become ready.', async () => {
    const update = await page.evaluate(() => window.choronoUpdates.status())
    if (update.phase === 'error' || (update.latest === expectedVersion && update.phase === 'ready')) return update
  }, 1_200_000)
  assert.equal(state.phase, 'ready', state.message)
  assert.equal(state.latest, expectedVersion)
  assert.equal(await initial.evaluate(({ app }) => app.getVersion()), bootstrapVersion)
  installedProfile = await initial.evaluate(({ app }) => app.getPath('userData'))
  assert.equal(await realpath(installedProfile), await realpath(profile))
  pendingPath = join(installedProfile, 'updates', windows ? 'pending.zip' : 'pending.deb')
  try { assert.equal((await stat(pendingPath)).size, state.size) }
  catch (error) {
    const files = await initial.evaluate(({ app }) => {
      const fs = process.getBuiltinModule('node:fs')
      const path = process.getBuiltinModule('node:path')
      const list = root => {
        try { return fs.readdirSync(path.join(root, 'updates')) }
        catch (readError) { return [readError.code] }
      }
      return { profile: list(app.getPath('userData')), defaultProfile: list(path.join(app.getPath('appData'), app.getName())) }
    })
    console.log('Ready update status:', JSON.stringify(state))
    console.log('Update files seen by Electron:', JSON.stringify(files))
    throw error
  }
  console.log('Background download verified and staged while the old release stayed open.')
} finally {
  await initial.close()
}

assert.ok((await stat(pendingPath)).isFile(), 'The verified package survived a normal quit.')
const port = await unusedPort()
const endpoint = 'http://127.0.0.1:' + port
const reopened = spawn(executable, [...args, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + port], {
  env: environment, stdio: 'inherit',
})
reopened.on('error', error => { console.error(error.message); process.exitCode = 1 })

await waitFor('The updated desktop window did not reopen.', async () => {
  const response = await fetch(endpoint + '/json/list', { signal: AbortSignal.timeout(2_000) })
  return (await response.json()).some(target => target.type === 'page' && target.url.startsWith('http://127.0.0.1:'))
})
const browser = await chromium.connectOverCDP(endpoint, { timeout: 30_000 })
try {
  const page = browser.contexts().flatMap(context => context.pages()).find(candidate => candidate.url().startsWith('http://127.0.0.1:'))
  assert.ok(page, 'The restarted Electron window should display the editor.')
  await page.locator(modes).waitFor({ timeout: 60_000 })
  const state = await page.evaluate(() => window.choronoUpdates.status())
  console.log('Visible application after reopening:', JSON.stringify(state))
  if (windows && state.version !== expectedVersion) {
    const cacheId = createHash('sha256').update(installedProfile.toLowerCase()).digest('hex').slice(0, 16)
    const cache = join(environment.LOCALAPPDATA, 'Chorono Editor', 'versions', cacheId)
    const entries = await readdir(cache).catch(error => [error.code])
    const prepared = await readFile(join(cache, 'attempted.json'), 'utf8').catch(() => undefined)
    console.log('Windows activation entries:', entries)
    if (prepared) console.log('Attempted version:', JSON.parse(JSON.parse(prepared).payload).version)
    const pending = await open(pendingPath, 'r').catch(() => undefined)
    if (pending) {
      const { WindowsUpdateStore } = (await import('../../packages/desktop/updates/installWindowsUpdate.cjs')).default
      const receipt = await (await fetch(`https://api.chorono.com/api/v1/editor/updates/${channel}/windows-x64`)).json()
      const payload = JSON.parse(receipt.payload)
      const store = new WindowsUpdateStore(cache + '-diagnostic', () => undefined)
      try {
        const staged = await store.prepare(pending, { ...payload, envelope: receipt }, AbortSignal.timeout(60_000))
        console.log('Independent native extraction succeeded:', staged)
      } catch (error) { console.error('Independent native extraction failed:', error) }
      finally { await pending.close() }
    }
  }
  assert.equal(state.version, expectedVersion)
  await page.waitForFunction(version => document.querySelector('.desktop-header-version')?.textContent === 'v' + version,
    expectedVersion, { timeout: 60_000 })
  assert.equal(await page.locator(modes).getByRole('button', { name: 'Game', exact: true }).count(), 0)
  assert.equal((await page.evaluate(() => window.choronoUpdates.status())).version, expectedVersion)
  if (windows) {
    const cacheId = createHash('sha256').update(installedProfile.toLowerCase()).digest('hex').slice(0, 16)
    const receipt = join(environment.LOCALAPPDATA, 'Chorono Editor', 'versions', cacheId, 'active.json')
    await waitFor('Windows did not activate the updated build from the original entry point.', async () => {
      const envelope = JSON.parse(await readFile(receipt, 'utf8'))
      return JSON.parse(envelope.payload).version === expectedVersion
    }, 420_000)
  } else {
    await waitFor('Ubuntu did not install the signed update through PolicyKit/dpkg.', async () => {
      const { stdout } = await run('dpkg-query', ['-W', '-f=${Version}', 'chorono-editor'])
      return stdout.trim() === expectedVersion.replaceAll('-', '~')
    }, 420_000)
  }
  console.log('The normal restart opened the installed ' + expectedVersion + ' with Game hidden.')
} finally {
  await browser.close()
}
process.exit(process.exitCode ?? 0)
