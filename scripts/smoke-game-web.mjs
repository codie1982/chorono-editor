import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'
import { measureGameWebBaseline } from './game-web-baseline.mjs'

const output = 'build/desktop/game-qa'
const args = process.argv.slice(2).join(' ')
assert.ok(['', '--baseline', '--baseline --dry-run'].includes(args), 'Usage: npm run game:smoke:web -- [--baseline [--dry-run]]')
const baseline = args.startsWith('--baseline')
const dryRun = args.endsWith('--dry-run')
const headed = baseline && process.env.CHORONO_GAME_BASELINE_HEADED === '1'
const fixture = await mkdtemp(join(tmpdir(), 'chorono-game-smoke-'))
const require = createRequire(import.meta.url)
let browser, server
try {
  const bundled = join(fixture, 'fixture.cjs')
  await build({ entryPoints: ['src/lib/game/export/__tests__/webGameFixture.ts'], outfile: bundled, bundle: true,
    platform: 'node', format: 'cjs', logOverride: { 'empty-import-meta': 'silent' } })
  const [runtime, wasm] = await Promise.all([
    readFile('public/game/chorono-game.generated.js'), readFile('public/game/chorono-behavior.wasm'),
  ])
  const { makeWebGameFixture, makeWebGameBaselineFixture, makeMotionHudFixture } = require(bundled)
  const zip = await (baseline ? makeWebGameBaselineFixture : makeWebGameFixture)(runtime, wasm)
  const files = unzipSync(zip)
  const menuFiles = baseline ? undefined : unzipSync(await makeWebGameFixture(runtime, wasm, true))
  const flowFiles = baseline ? undefined : unzipSync(await makeWebGameFixture(runtime, wasm, 'flow'))
  const hudFiles = baseline ? new Map() : new Map(await Promise.all(['hud-screen', 'hud-direct'].map(async (key, index) => {
    const archive = await makeMotionHudFixture(runtime, wasm, index === 0)
    return [key, { archive, files: unzipSync(archive) }]
  })))
  const levelHudFiles = baseline ? undefined : unzipSync(await makeWebGameFixture(runtime, wasm, 'level-hud'))
  await mkdir(output, { recursive: true })
  const directory = baseline ? await mkdtemp(join(output, 'g1-sprite-baseline-')) : join(output, 'web')
  await mkdir(directory, { recursive: true })
  await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(join(directory, name), bytes)))
  await writeFile(baseline ? join(directory, 'sprite-grid.chorono-game.zip') : join(output, 'valley-gate.chorono-game.zip'), zip)
  await Promise.all(Array.from(hudFiles, ([key, item]) => writeFile(join(output, `${key}.chorono-game.zip`), item.archive)))

  const contentTypes = { 'index.html': 'text/html', 'game.js': 'text/javascript', 'game.json': 'application/json',
    'manifest.json': 'application/json', 'behavior.wasm': 'application/wasm' }
  server = createServer((request, response) => {
    if (request.url === '/favicon.ico') { response.writeHead(204).end(); return }
    const route = /^\/demo\/([^/]+)\/(.*)$/.exec(request.url ?? '')
    const profile = route?.[1]
    const source = profile === 'flow' ? flowFiles : profile === 'menu' ? menuFiles :
      profile === 'level-hud' ? levelHudFiles : hudFiles.get(profile)?.files ?? files
    const key = route?.[2] || 'index.html'
    if (!source || !Object.hasOwn(contentTypes, key)) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'Content-Type': contentTypes[key], 'Content-Length': source[key].length }).end(source[key])
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({ headless: !headed, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
  const page = await browser.newPage(baseline
    ? { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }
    : { viewport: { width: 1050, height: 750 }, hasTouch: true })
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('requestfailed', request => errors.push(`${request.url()}: ${request.failure()?.errorText}`))
  const url = `http://127.0.0.1:${server.address().port}/demo/nested/`
  if (baseline) {
    await measureGameWebBaseline({ browser, page, url, directory, files, errors, dryRun, headed })
  } else {
    await verifyValleyGate(browser, page, url, errors)
    await verifyInvalidBehaviorResources(browser, url, files)
    await verifyAuthoredMainMenu(browser, new URL('../menu/', url).href)
    await verifyGameFlow(browser, new URL('../flow/', url).href)
    for (const key of hudFiles.keys()) await verifyMotionHud(browser, new URL(`../${key}/`, url).href, key)
    await verifyLevelHud(browser, new URL('../level-hud/', url).href)
  }
} finally {
  await browser?.close()
  await new Promise(resolve => server ? server.close(() => resolve()) : resolve())
  await rm(fixture, { recursive: true, force: true })
}

/** Check the packaged HUD on both sides of a real world transition and after Continue. */
async function verifyLevelHud(browser, url) {
  const page = await browser.newPage({ viewport: { width: 970, height: 650 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const status = text => page.getByRole('status').filter({ hasText: text }).waitFor()
  const hud = id => page.locator(`canvas[data-game-ui-screen="${id}"]`).waitFor()
  try {
    await page.goto(url)
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await status('Courtyard')
    await hud('courtyard-hud')
    await page.waitForTimeout(75)
    await page.keyboard.press('e')
    await page.keyboard.down('d')
    await page.waitForTimeout(600)
    await page.keyboard.up('d')
    await page.keyboard.press('e')
    await status('Bridge')
    await hud('game-hud')
    await page.getByRole('button', { name: 'Save checkpoint' }).click()
    await status('Checkpoint saved.')
    await page.reload()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await status('Bridge')
    await hud('game-hud')
    assert.deepEqual(errors, [])
    console.log('Level HUD: override, inherited Game HUD on exit, and checkpoint Continue verified.')
  } finally { await page.close() }
}

/** Verify the native output hit regions and the same-tick value before pulse
 * ordering with actual pixels in both Game HUD packaging paths. */
async function verifyMotionHud(browser, url, key) {
  const page = await browser.newPage({ viewport: { width: 970, height: 650 }, hasTouch: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const status = text => page.getByRole('status').filter({ hasText: text }).waitFor()
  const isLit = (expected) => page.waitForFunction((lit) => {
    const canvas = document.querySelector('canvas')
    if (!canvas?.clientWidth || !canvas.clientHeight) return false
    const scale = Math.min(canvas.clientWidth / 640, canvas.clientHeight / 360)
    const x = (canvas.clientWidth / 2 - 220 * scale) * canvas.width / canvas.clientWidth
    const y = (canvas.clientHeight / 2 - 120 * scale) * canvas.height / canvas.clientHeight
    const [r, g, b] = canvas.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data
    return (r === 255 && g === 94 && b === 89) === lit
  }, expected)
  try {
    await page.goto(url)
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    const inspect = page.getByRole('button', { name: 'Inspect HUD', exact: true })
    const confirm = page.getByRole('button', { name: 'Confirm HUD', exact: true })
    await confirm.waitFor()
    await isLit(false)
    await inspect.focus()
    await page.keyboard.press('Enter')
    await status('HUD inspected')
    await isLit(false)
    await confirm.tap()
    await status('HUD confirmed')
    await isLit(true)
    await page.setViewportSize({ width: 460, height: 800 })
    await isLit(true)
    assert.deepEqual(errors, [])
    await page.screenshot({ path: join(output, `${key}.png`) })
    console.log(`Motion HUD ${key}: keyboard and touch routing, committed Boolean guard, rendered pulse and portrait placement verified`)
  } finally { await page.close() }
}

/** Exercise authored keyboard/touch actions and prove that Continue refreshes
 * the stored generation before admission, even after the button was enabled. */
async function verifyAuthoredMainMenu(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const status = text => page.getByRole('status').filter({ hasText: text }).waitFor()
  const viewport = page.getByLabel('Game viewport')
  const start = page.getByRole('button', { name: 'Start Game', exact: true })
  const resume = page.getByRole('button', { name: 'Continue', exact: true })
  try {
    await page.goto(url)
    await status('No saved game.')
    assert.equal(await resume.isDisabled(), true)
    assert.equal(await viewport.getAttribute('data-game-tick'), null)
    const hit = await start.boundingBox()
    assert.ok(hit)
    await page.waitForFunction(({ canvas, hit }) => {
      const bounds = canvas.getBoundingClientRect()
      const x = Math.floor((hit.x + hit.width * .86 - bounds.x) * canvas.width / bounds.width)
      const y = Math.floor((hit.y + hit.height * .22 - bounds.y) * canvas.height / bounds.height)
      return Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data).join(',') === '80,45,147,255'
    }, { canvas: await viewport.elementHandle(), hit })
    await page.screenshot({ path: join(output, 'web-main-menu-empty.png') })

    await start.focus()
    await page.keyboard.press('Enter')
    await status('Courtyard')
    await page.waitForFunction(canvas => canvas.dataset.gamePlayerX === '30' && canvas.dataset.gamePlayerY === '48', await viewport.elementHandle())
    await page.waitForTimeout(75)
    await page.keyboard.press('e')
    await page.keyboard.down('d')
    await page.waitForTimeout(600)
    await page.keyboard.up('d')
    await page.keyboard.press('e')
    await status('Bridge')
    await page.getByRole('button', { name: 'Save checkpoint' }).click()
    await status('Checkpoint saved.')

    await page.reload()
    await status('Continue is available.')
    assert.equal(await resume.isEnabled(), true)
    await page.screenshot({ path: join(output, 'web-main-menu-continue.png') })
    await start.focus()
    await page.keyboard.press('ArrowDown')
    assert.equal(await resume.evaluate(element => document.activeElement === element), true)
    await page.keyboard.press('Enter')
    await status('Bridge')
    await page.waitForFunction(canvas => canvas.dataset.gamePlayerX === '34' && canvas.dataset.gamePlayerY === '48', await viewport.elementHandle())

    await page.reload()
    await status('Continue is available.')
    await damageCheckpoint(page, 'player:main-menu-smoke:main-menu-smoke:main')
    await resume.click()
    await status('The saved game is damaged.')
    assert.equal(await resume.isDisabled(), true)
    assert.equal(await viewport.getAttribute('data-game-tick'), null)
    assert.deepEqual(errors, [])
  } finally { await page.close() }

  const mobile = await browser.newPage({ viewport: { width: 405, height: 720 }, hasTouch: true, isMobile: true })
  try {
    await mobile.goto(url)
    await mobile.getByRole('status').filter({ hasText: 'No saved game.' }).waitFor()
    await mobile.screenshot({ path: join(output, 'web-main-menu-touch.png') })
    await mobile.getByRole('button', { name: 'Start Game', exact: true }).tap()
    await mobile.getByRole('status').filter({ hasText: 'Courtyard' }).waitFor()
  } finally { await mobile.close() }
  console.log('Authored Main Menu: shared 2D artwork, keyboard Start and Continue, checkpoint spawn, changed-after-load rejection, and 9:16 touch passed.')
}

/** Damage only the copied smoke slot's head, leaving the backup bytes intact. */
async function damageCheckpoint(page, key) {
  await page.evaluate(key => new Promise((resolve, reject) => {
    const request = indexedDB.open('chorono-game-checkpoints-v1', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('slots', 'readwrite')
      const slots = tx.objectStore('slots')
      const entry = slots.get(key)
      entry.onsuccess = () => slots.put({ ...entry.result, current: { ...entry.result.current, payload: '{}' } }, key)
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  }), key)
}

/** Run the authored Loading, explicit spawn and terminal Result in Chromium.
 * Leave Slot 1 empty and promote Slot 2's previous generation after damage. */
async function verifyGameFlow(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const status = text => page.getByRole('status').filter({ hasText: text }).waitFor()
  const button = name => page.getByRole('button', { name, exact: true })
  const viewport = page.getByLabel('Game viewport')
  const slots = page.getByRole('combobox', { name: 'Checkpoint slot' })
  try {
    await page.goto(url)
    await status('No saved game.')
    await button('Start Game').focus()
    await page.keyboard.press('Tab')
    assert.equal(await slots.evaluate(element => document.activeElement === element), true, 'The checkpoint picker is reachable from the authored menu.')
    await slots.selectOption('slot-2')
    await status('No saved game.')
    await page.evaluate(() => {
      const canvas = document.querySelector('#viewport')
      const seen = [canvas.dataset.gameUiScreen]
      window.gameFlowSmoke = { seen, cancelled: false }
      new MutationObserver(() => {
        const screen = canvas.dataset.gameUiScreen
        if (seen.at(-1) !== screen) seen.push(screen)
        if (screen !== 'loading' || window.gameFlowSmoke.cancelled) return
        const cancel = document.querySelector('[data-game-ui-action="cancelLoad"]:enabled')
        if (!cancel) throw new Error('The authored Loading action is not enabled.')
        window.gameFlowSmoke.cancelled = true
        cancel.click()
      }).observe(canvas, { attributes: true, attributeFilter: ['data-game-ui-screen'] })
    })
    await button('Start Game').click()
    await page.waitForFunction(() => window.gameFlowSmoke.cancelled && document.querySelector('#viewport').dataset.gameUiScreen === 'main-menu')
    assert.equal(await viewport.getAttribute('data-game-tick'), null)
    await button('Start Game').click()
    await status('Courtyard')
    const atSelectedSpawn = async () => page.waitForFunction(canvas => canvas.dataset.gamePlayerX === '40' && canvas.dataset.gamePlayerY === '48',
      await viewport.elementHandle())
    await atSelectedSpawn()
    await button('Save checkpoint').click()
    await status('Checkpoint saved.')
    await viewport.focus()
    await page.keyboard.press('e')
    await page.keyboard.down('d')
    await page.waitForTimeout(600)
    await page.keyboard.up('d')
    await page.keyboard.press('e')
    await status('Bridge')
    await button('Save checkpoint').click()
    await status('Checkpoint saved.')
    assert.equal(await page.evaluate(() => window.gameFlowSmoke.seen.filter(screen => screen === 'loading').length >= 3), true)
    await viewport.focus()
    await page.keyboard.press('e')
    await status('Game completed.')
    await page.getByRole('dialog', { name: 'Result' }).waitFor()
    const tick = await viewport.getAttribute('data-game-tick')
    await page.waitForTimeout(80)
    assert.equal(await viewport.getAttribute('data-game-tick'), tick)
    await page.screenshot({ path: join(output, 'web-game-flow-result.png') })
    await button('Retry').click()
    await status('Courtyard')
    await atSelectedSpawn()

    await page.reload()
    await status('No saved game.')
    assert.equal(await slots.inputValue(), 'main')
    assert.equal(await button('Continue').isDisabled(), true)
    await slots.selectOption('slot-2')
    await status('Continue is available.')
    await damageCheckpoint(page, 'player:flow-smoke:flow-smoke:slot-2')
    await button('Continue').click()
    await button('Recover Previous').waitFor()
    assert.equal(await button('Continue').isDisabled(), true)
    assert.equal(await viewport.getAttribute('data-game-tick'), null)
    await page.screenshot({ path: join(output, 'web-game-flow-recover.png') })
    await button('Recover Previous').click()
    await status('Previous checkpoint recovered.')
    await button('Continue').click()
    await status('Courtyard')
    await atSelectedSpawn()
    assert.deepEqual(errors, [])
  } finally { await page.close() }
  console.log('Game Flow: authored Loading and Cancel, chosen entry spawn, terminal Result and Retry, independent slots and verified previous-generation restore passed.')
}

/** Prove bad payloads stop at startup, before the first tick or controller input. */
async function verifyInvalidBehaviorResources(browser, url, files) {
  const page = await browser.newPage()
  try {
    await page.route('**/behavior.wasm', route => route.fulfill({ contentType: 'application/wasm', body: Buffer.from('tampered') }))
    await page.goto(url)
    await page.getByRole('status').filter({ hasText: 'Could not load the verified Game behavior module' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Start', exact: true }).isVisible(), false)
    await page.unroute('**/behavior.wasm')

    const content = JSON.parse(Buffer.from(files['game.json']).toString())
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString())
    assert.ok(content.behaviorPrograms.length > 0)
    content.behaviorPrograms[0].nodeIds[0] = 'wrong-source-node'
    const changed = JSON.stringify(content)
    manifest.contentIntegrity = 'sha256-' + createHash('sha256').update(changed).digest('base64')
    await page.route('**/manifest.json', route => route.fulfill({ json: manifest }))
    await page.route('**/game.json', route => route.fulfill({ contentType: 'application/json', body: changed }))
    await page.reload()
    await page.getByRole('status').filter({ hasText: 'cooked behavior program does not match its source' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Start', exact: true }).isVisible(), false)
    console.log(`Player ${manifest.runtimeVersion} blocked a tampered WASM module and an inconsistent cooked program before Start.`)
  } finally { await page.close() }
}

/** Exercise the legacy movement, touch and checkpoint fixture independently
 * of the sprite workload. Both use the same static package and browser path. */
async function verifyValleyGate(browser, page, url, errors) {
  const expectStatus = async expected => {
    try { await page.getByRole('status').filter({ hasText: expected }).waitFor() }
    catch (error) { throw new Error(`Expected ${expected}, player reported ${await page.getByRole('status').textContent()}: ${errors.join('\n')}\n${error.message}`) }
  }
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
  await page.waitForFunction(element => {
    const data = element.getContext('2d').getImageData(0, 0, element.width, element.height).data
    for (let i = 0; i < data.length; i += 4) if (data[i + 2] > 100) return true
    return false
  }, await canvas.elementHandle())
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
}
