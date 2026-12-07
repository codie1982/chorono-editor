import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const fixture = process.argv[2] ?? 'destruction-inspection'
const expectedPointerCount = {
  'destruction-geometry': 0, 'destruction-inspection': 2, 'destruction-distribution': 5,
  'destruction-spline': 3, 'destruction-patterns': 1, 'destruction-secondary': 1, 'destruction-mask': 1,
  'destruction-physics': 4, 'physics-rope': 6, 'physics-cloth': 4, 'physics-fluid': 3, 'physics-fluid-surface': 3, 'physics-gas': 3, 'physics-fire': 3,
}
assert(Object.hasOwn(expectedPointerCount, fixture), 'Use a prepared EditorPage fixture.')
const output = resolve(process.argv[3] ?? `/tmp/chorono-${fixture}`)
assert(existsSync(join(output, fixture + '.html')), 'Prepare the standalone Destruction fixture first.')

/** Play the prepared standalone production EditorPage at a private origin. The
 * page asks for trusted browser clicks when it needs exact hit-test evidence.
 * The host writes a report and screenshot after the real editor assertions. */
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1050 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  let fluidWorkerLoads = 0, gasWorkerLoads = 0
  await page.route('https://fracture-check.invalid/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/fluid-worker.js') fluidWorkerLoads++
    if (pathname === '/gas-worker.js') gasWorkerLoads++
    const file = [
      join(output, pathname === '/' ? fixture + '.html' : pathname),
      resolve('public', pathname.slice(1)),
    ].find(existsSync)
    return file ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' })
  })
  await page.goto('https://fracture-check.invalid/')
  await page.locator('#run').evaluate(button => button.click(), undefined, { timeout: 8000 })

  const deadline = Date.now() + 75000
  let pointerCount = 0
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => ({
      status: document.getElementById('status')?.textContent ?? '',
      request: document.getElementById('run')?.closest('aside')?.dataset.pointerRequest,
      screenshot: document.getElementById('run')?.closest('aside')?.dataset.screenshotRequest,
    }))
    if (/PASS|FAIL/.test(state.status)) break
    if (state.screenshot && /^[a-z0-9-]+$/.test(state.screenshot)) {
      await page.screenshot({ path: join(output, state.screenshot + '.png') })
      await page.evaluate(() => { delete document.getElementById('run').closest('aside').dataset.screenshotRequest })
    }
    if (state.request) {
      const { x, y, to, cancel } = JSON.parse(state.request)
      if (to) {
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(to.x, to.y, { steps: 8 })
        if (cancel) await page.keyboard.press('Escape')
        await page.mouse.up()
      } else await page.mouse.click(x, y)
      await page.evaluate(() => { delete document.getElementById('run').closest('aside').dataset.pointerRequest })
      pointerCount++
      if (fixture === 'destruction-inspection' && pointerCount === 2) {
        await page.screenshot({ path: join(output, 'inspection-selection.png') })
      } else if (fixture === 'destruction-distribution' && pointerCount === 5) {
        await page.screenshot({ path: join(output, 'distribution-point-move.png') })
      }
    }
    await new Promise(release => setTimeout(release, 25))
  }
  const status = await page.locator('#status').textContent()
  const report = await page.locator('#report').textContent()
  const fluidFixture = fixture === 'physics-fluid' || fixture === 'physics-fluid-surface'
  const expectedGasWorkerLoads = { 'physics-gas': 4, 'physics-fire': 3 }[fixture]
  const gasFixture = expectedGasWorkerLoads !== undefined
  const result = { status, report, errors, pointerCount, ...(fluidFixture ? { fluidWorkerLoads } : {}), ...(gasFixture ? { gasWorkerLoads } : {}) }
  console.log(JSON.stringify(result))
  await writeFile(join(output, 'acceptance-result.json'), JSON.stringify(result, null, 2) + '\n')
  await page.screenshot({ path: join(output, fixture + '-acceptance.png') })
  const expectedFluidWorkerLoads = fixture === 'physics-fluid-surface' ? 1 : undefined
  assert(/^PASS/.test(status ?? '') && errors.length === 0 && pointerCount === expectedPointerCount[fixture]
    && (expectedFluidWorkerLoads === undefined || fluidWorkerLoads === expectedFluidWorkerLoads)
    && (!gasFixture || gasWorkerLoads === expectedGasWorkerLoads),
    'Destruction acceptance failed. See acceptance-result.json.')
} finally {
  await browser.close()
}
