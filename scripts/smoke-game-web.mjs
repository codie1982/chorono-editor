import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'

const output = 'build/desktop/game-qa'
const fixture = await mkdtemp(join(tmpdir(), 'chorono-game-smoke-'))
const require = createRequire(import.meta.url)
let browser, server
try {
  const bundled = join(fixture, 'fixture.cjs')
  await build({ entryPoints: ['src/lib/game/export/__tests__/webGameFixture.ts'], outfile: bundled, bundle: true,
    platform: 'node', format: 'cjs', logOverride: { 'empty-import-meta': 'silent' } })
  const runtime = await readFile('public/game/chorono-game.generated.js')
  const zip = await require(bundled).makeWebGameFixture(runtime)
  const files = unzipSync(zip)
  const directory = join(output, 'web')
  await mkdir(directory, { recursive: true })
  await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(join(directory, name), bytes)))
  await writeFile(join(output, 'valley-gate.chorono-game.zip'), zip)

  const contentTypes = { 'index.html': 'text/html', 'game.js': 'text/javascript', 'game.json': 'application/json', 'manifest.json': 'application/json' }
  server = createServer((request, response) => {
    if (request.url === '/favicon.ico') { response.writeHead(204).end(); return }
    const key = request.url?.replace(/^\/demo\/nested\//, '') || 'index.html'
    if (!Object.hasOwn(contentTypes, key)) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'Content-Type': contentTypes[key], 'Content-Length': files[key].length }).end(files[key])
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
  const page = await browser.newPage({ viewport: { width: 1050, height: 750 }, hasTouch: true })
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('requestfailed', request => errors.push(`${request.url()}: ${request.failure()?.errorText}`))
  const expectStatus = async expected => {
    try { await page.getByRole('status').filter({ hasText: expected }).waitFor() }
    catch (error) { throw new Error(`Expected ${expected}, player reported ${await page.getByRole('status').textContent()}: ${errors.join('\n')}\n${error.message}`) }
  }
  const url = `http://127.0.0.1:${server.address().port}/demo/nested/`
  await page.goto(url)
  await expectStatus('Ready. Select Start to play.')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expectStatus('Courtyard')
  const canvas = page.getByLabel('Game viewport')
  await page.waitForFunction(element => {
    const ctx = element.getContext('2d')
    const color = x => [...ctx.getImageData(x, Math.floor(element.height / 4), 1, 1).data].join(',')
    return color(0) === '16,21,30,255' && color(Math.floor(element.width / 2)) === '23,31,45,255'
  }, await canvas.elementHandle())
  const picture = await canvas.evaluate(element => {
    const row = element.getContext('2d').getImageData(0, Math.floor(element.height / 4), element.width, 1).data
    return { backing: element.width, css: element.clientWidth,
      width: Array.from({ length: element.width }).filter((_, index) => row[4 * index] === 23).length }
  })
  assert.ok(Math.abs(picture.width - 240 * picture.backing / picture.css) <= 2,
    'The configured 120px design must use a centered two-times integer scale.')
  await page.waitForTimeout(75)
  await page.keyboard.press('e')
  await page.keyboard.down('d')
  await page.waitForTimeout(600)
  await page.keyboard.up('d')
  await page.keyboard.press('e')
  await expectStatus('Bridge')
  await page.getByRole('button', { name: 'Save checkpoint' }).click()
  await expectStatus('Checkpoint saved.')
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expectStatus('Bridge')
  await canvas.waitFor()
  const nonBackground = await canvas.evaluate(element => {
    const data = element.getContext('2d').getImageData(0, 0, element.width, element.height).data
    for (let i = 0; i < data.length; i += 4) if (data[i + 2] > 100) return true
    return false
  })
  assert.equal(nonBackground, true, 'The restored frame must include the composition-backed player.')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(output, 'web-bridge.png') })
  console.log('Valley Gate web package: nested HTTP path, live keyboard exit, checkpoint reload and rendered composition passed.')

  const mobile = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })
  mobile.on('pageerror', error => errors.push(error.message))
  await mobile.goto(url)
  await mobile.getByRole('button', { name: 'Start', exact: true }).tap()
  await mobile.getByRole('status').filter({ hasText: 'Courtyard' }).waitFor()
  await mobile.getByRole('button', { name: 'Interact', exact: true }).tap()
  const move = mobile.getByRole('button', { name: 'Move right' })
  await move.scrollIntoViewIfNeeded()
  const bounds = await move.boundingBox()
  assert.ok(bounds)
  const touch = await mobile.context().newCDPSession(mobile)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
    { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
  ] })
  await mobile.waitForTimeout(600)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await mobile.getByRole('button', { name: 'Interact', exact: true }).tap()
  await mobile.getByRole('status').filter({ hasText: 'Bridge' }).waitFor()
  assert.deepEqual(errors, [])
  await mobile.screenshot({ path: join(output, 'web-touch-bridge.png') })
  console.log('Valley Gate touch controls passed in a Chromium mobile viewport.')
} finally {
  await browser?.close()
  await new Promise(resolve => server ? server.close(() => resolve()) : resolve())
  await rm(fixture, { recursive: true, force: true })
}
