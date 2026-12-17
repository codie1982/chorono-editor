import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

// Separate origin: no user editor/MCP source, production hooks under StrictMode.
const output = path.resolve(process.argv.slice(2).find(value => value !== '--check') ?? 'artifacts/numeric-expression')
await mkdir(output, { recursive: true })
await build({ entryPoints: ['src/components/inputs/expressions/__tests__/browser-numeric-expression.tsx'], bundle: true,
  platform: 'browser', target: 'es2022', jsx: 'automatic', tsconfig: 'tsconfig.json',
  define: { 'process.env': '{}', 'process.env.NODE_ENV': '"development"' }, outfile: path.join(output, 'check.js'), loader: { '.wasm': 'empty' } })
execFileSync('node_modules/.bin/tailwindcss', ['-i', 'src/app/globals.css', '-o', path.join(output, 'base.css'), '--minify'], { stdio: 'pipe' })
await writeFile(path.join(output, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>Chorono numeric expression acceptance</title><link rel="stylesheet" href="base.css"></head><body><div id="app"></div><script src="check.js"></script></body></html>')
console.log(JSON.stringify({ output }))

/** Drive actual mouse capture in Chromium against the isolated production
 * controls. A draft may change during drag, history changes on release. */
async function verifyNumericGestures(page) {
  await page.goto(pathToFileURL(path.join(output, 'index.html')).href)
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByRole('textbox', { name, exact: true })
  const undo = async () => JSON.parse(await page.locator('#counts').textContent()).undo
  await button('Test burst').click()
  const burst = field('Burst Count')
  const edit = async value => { await burst.fill(String(value)); await burst.press('Enter') }
  const verify = async value => {
    await page.waitForFunction(([el, n]) => el.value === String(n), [await burst.elementHandle(), value])
    assert.equal(await burst.inputValue(), String(value))
  }
  await edit(26)
  const up = button('Increase Burst Count'), down = button('Decrease Burst Count')
  await up.click()
  await verify(27)
  await down.click()
  await verify(26)
  for (const [target, pixels, expected, cancel] of [[up, 10, 16, false], [down, -24, 40, false], [up, 30, 10, true]]) {
    const start = await undo()
    await target.scrollIntoViewIfNeeded()
    const box = await target.boundingBox()
    await page.mouse.move(box.x + 6, box.y + 5)
    await page.mouse.down()
    await page.mouse.move(box.x + 6, box.y + 5 + pixels, { steps: 4 })
    await verify(expected)
    assert.equal(await undo(), start)
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await verify(cancel ? 40 : expected)
    assert.equal(await undo(), start + (cancel ? 0 : 1))
  }
  for (const value of [1, 26, 500]) for (const arrow of [up, down]) {
    await edit(value)
    await arrow.click({ button: 'right' })
    await verify(60)
  }
  await button('Edit expression for Burst Count').click()
  await field('Formula for Burst Count').fill('53/2')
  await page.getByText(/Result 26.5 requires/).waitFor()
  assert.equal(await button('Apply formula').isDisabled(), true)
  await button('round(53/2)').click()
  await button('Apply formula').click()
  await verify(27)
  console.log('Verified numeric drag, cancellation, history, reset and integer expressions.')
}

if (process.argv.includes('--check')) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1560, height: 1050 } })
    page.setDefaultTimeout(7000)
    await verifyNumericGestures(page)
  } finally { await browser.close() }
}
