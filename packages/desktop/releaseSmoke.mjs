import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { _electron } from 'playwright'

const version = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8')).version

/** Open a native release artifact with an isolated profile and verify the real
 * startup window, preload, and local Next service before publishing. */
async function smoke(executablePath) {
  const port = await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(error => error ? reject(error) : resolvePort(String(port)))
    })
  })
  const profile = await mkdtemp(resolve(tmpdir(), 'chorono-release-'))
  let application
  try {
    application = await _electron.launch({ executablePath: resolve(executablePath), timeout: 60_000,
      args: [`--user-data-dir=${profile}`], env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: port } })
    const page = await application.firstWindow({ timeout: 45_000 })
    assert.deepEqual(await application.evaluate(({ app }) => [app.isPackaged, app.getVersion(), process.arch]),
      [true, version, process.arch])
    await page.waitForFunction(() => window.choronoDesktop === true)
    await page.getByRole('button', { name: 'Open editor', exact: true }).waitFor()
    const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
    await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).waitFor()
    assert.equal(await modes.getByRole('button', { name: 'Game', exact: true }).count(), 0)
    assert.equal((await fetch(new URL(page.url()).origin)).status, 403)
    console.log(`Chorono Editor ${version} started on ${process.platform} ${process.arch}.`)
  } finally {
    try { await application?.close() }
    finally { await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }) }
  }
}

if (!process.argv[2]) throw new Error('Pass the executable extracted from the release package.')
await smoke(process.argv[2])
