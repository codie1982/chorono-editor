import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { smokePort } from '../../packages/desktop/smoke.mjs'

/** Check the real web entry point with the retired flag set, in an isolated
 * browser. Own and close only the Next process started by this test. */
async function checkWebEditor() {
  const port = await smokePort()
  const origin = `http://127.0.0.1:${port}`
  const env = { ...process.env, CHORONO_MCP_ENABLED: '1', NEXT_TELEMETRY_DISABLED: '1' }
  delete env.CHORONO_DESKTOP_SESSION
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', process.argv.includes('--dev') ? 'dev' : 'start',
    '-H', '127.0.0.1', '-p', port], { env, stdio: 'inherit' })
  const ended = once(child, 'exit')
  let browser
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error('Next stopped during startup')
      if (await fetch(origin).then(r => r.ok, () => false)) break
      await delay(150)
    }
    browser = await chromium.launch({ channel: process.env.CHORONO_CHROME_CHANNEL ?? 'chrome' })
    const page = await browser.newPage()
    page.on('pageerror', error => console.error(error.message.slice(0, 240)))
    const requests = []
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/mcp') requests.push(request.method())
    })
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120000 })
    const open = page.getByRole('button', { name: 'Open editor', exact: true })
    const canvas = page.getByTestId('canvas-viewport')
    await open.or(canvas).first().waitFor({ timeout: 90000 }).catch(async error => {
      console.error((await page.locator('body').innerText()).slice(0, 240))
      throw error
    })
    if (await open.isVisible()) await open.click()
    await canvas.waitFor()
    await canvas.click({ button: 'right' })
    assert.equal(await page.getByRole('button', { name: 'MCP editor connection' }).count(), 0)
    assert.equal(await page.getByRole('menuitem', { name: 'Agent', exact: true }).count(), 0)
    assert.deepEqual(requests, [])
    for (const method of ['GET', 'POST']) {
      const response = await fetch(origin + '/api/mcp?op=status', { method,
        headers: { origin, 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ op: 'pair' }) : undefined })
      assert.equal(response.status, 404)
      assert.equal(await response.text(), '')
    }
    console.log('Web editor opened without MCP requests or controls. Status and pairing returned 404.')
  } finally {
    await browser?.close()
    if (child.exitCode === null) child.kill('SIGTERM')
    await ended
  }
}

await checkWebEditor()
