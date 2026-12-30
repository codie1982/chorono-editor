import assert from 'node:assert/strict'
import { mkdtemp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname,join,resolve } from 'node:path'
import { _electron } from 'playwright'
import { verifyRenderRevision } from '../../packages/desktop/render/revision.mjs'
import { transportCapabilities } from '../../packages/desktop/render/transport.cjs'

// Check the actual installation after extraction or DEB installation.
const runtime = join(dirname(resolve(process.argv[2])), 'resources', 'chorono-render')
await verifyRenderRevision(runtime)
assert.deepEqual(await transportCapabilities(runtime), {
  version: 2, oidn: true, temporal: true, glossyMinSamples: 4096,
})
console.log('The installed renderer reports the pinned revision, OIDN and temporal filtering.')
const profile = await realpath(await mkdtemp(join(tmpdir(), 'chorono-064-')))
const app = await _electron.launch({
  executablePath:resolve(process.argv[2]), timeout:90_000,
  args:['--user-data-dir='+profile,...(process.platform==='linux'?['--no-sandbox']:[])],
  env:{...process.env,CHORONO_ANALYTICS_DISABLED:'1'},
})
try {
  const page = await app.firstWindow({timeout:60_000})
  assert.deepEqual(await app.evaluate(({app})=>[app.isPackaged,app.getVersion(),process.arch]),[true,'0.6.4','x64'])
  await page.waitForFunction(()=>window.choronoDesktop===true)
  await page.locator('nav[aria-label="Editor mode"]').waitFor({timeout:60_000})
  await page.getByText('Open editor',{exact:true}).first().waitFor({state:'attached',timeout:60_000})
  await page.getByText('Recent projects',{exact:true}).first().waitFor({state:'attached',timeout:60_000})
  await page.waitForFunction(()=>document.querySelector('.desktop-header-version')?.textContent==='v0.6.4')
  const state=await page.evaluate(()=>window.choronoUpdates.status())
  assert.equal(state.version,'0.6.4')
  assert.notEqual(state.phase,'disabled')
  assert.equal((await fetch(new URL(page.url()).origin)).status,403)
  console.log('Verified the packaged Editor version, Home tabs, preload, private host and updater on '+process.platform)
} finally { await app.close() }
