import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
const require = createRequire(new URL('../../packages/desktop/package.json', import.meta.url))
const { chromium } = require('playwright'), { expect } = require('playwright/test')
const url = process.argv[2] ?? 'http://127.0.0.1:4341', output = process.argv[3] ?? '/private/tmp/chorono-creation-acceptance'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true }), report = { cases: [], errors: [], mouseMoveAndScreenshotMs: [] }
/** Arm the actual Add menu; no source insertion or editor-state injection. */
async function arm(page, kind) {
  await page.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  if (kind === 'box') await page.getByRole('button', { name: /^Add Box;/ }).click()
  else { await page.getByRole('button', { name: /^Add Box;/ }).press('ArrowDown'); await page.getByRole('button', { name: `Add ${kind}`, exact: true }).press('Enter') }
  await expect(page.getByRole('region', { name: '3D creation', exact: true })).toBeVisible()
}
/** Real mouse-up, buttons=0 hover and second click, including final sample.
 * The original Box acts as a control for source/selection preservation. */
async function draw(page, kind, plane = 'xy') {
  await arm(page, kind); await page.getByLabel('Creation plane', { exact: true }).selectOption(plane)
  const r = await page.locator('#model-detail-canvas').boundingBox(), x = r.x + r.width * .20, y = r.y + r.height * .81
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 110, y - 55, { steps: 8 }); await page.mouse.up()
  const secondary = ['box', 'cylinder', 'cone', 'ellipse'].includes(kind)
  const name = kind[0].toUpperCase() + kind.slice(1), count = kind === 'box' ? 2 : 1
  if (secondary) {
    await expect(page.getByRole('treeitem', { name, exact: true })).toHaveCount(kind === 'box' ? 1 : 0)
    const field = page.getByLabel(kind === 'ellipse' ? 'Creation second radius' : 'Creation height', { exact: true })
    await expect(field).toHaveValue('0')
    for (let i = 1; i <= 6; i++) { const started = performance.now(); await page.mouse.move(x + 110 + i * 4, y - 55 - i * 12); await page.screenshot({ path: `${output}/preview-latest.png` }); report.mouseMoveAndScreenshotMs.push(performance.now() - started) }
    assert.ok(Math.abs(Number(await field.inputValue())) > .001)
    await page.screenshot({ path: `${output}/${kind}-preview.png` })
    await page.mouse.down(); await page.mouse.up()
  }
  await expect(page.getByRole('treeitem', { name, exact: true })).toHaveCount(count)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByRole('treeitem', { name, exact: true })).toHaveCount(count - 1)
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(page.getByRole('treeitem', { name, exact: true })).toHaveCount(count)
  if (['rectangle', 'circle', 'ellipse'].includes(kind)) {
    await page.mouse.click(r.x + r.width * .88, r.y + r.height * .86)
    await page.mouse.click(x + 110, y - 55)
    await expect(page.getByRole('region', { name: 'Shape properties', exact: true })).toBeVisible()
  }
  return name
}
try {
  for (const kind of ['box', 'cylinder', 'cone', 'sphere', 'plane', 'rectangle', 'circle', 'ellipse']) {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } }); page.setDefaultTimeout(20_000)
    page.on('pageerror', e => report.errors.push(e.message))
    try {
      await page.goto(url); await page.getByRole('button', { name: 'Open mesh editor', exact: true }).click()
      await page.getByRole('treeitem', { name: 'Box', exact: true }).waitFor()
      const name = await draw(page, kind)
      if (['rectangle', 'circle', 'ellipse'].includes(kind)) {
        await page.getByRole('treeitem', { name, exact: true }).click()
        await expect(page.getByRole('region', { name: 'Shape properties', exact: true })).toBeVisible()
        await page.getByRole('button', { name: 'Object Tools', exact: true }).click()
        await page.getByRole('menuitem', { name: 'Clone', exact: true }).click()
        await expect(page.getByRole('treeitem', { name: `${name} Copy`, exact: true })).toBeVisible()
        await page.getByRole('button', { name: 'Undo', exact: true }).click(); await page.getByRole('button', { name: 'Redo', exact: true }).click()
      }
      await page.screenshot({ path: `${output}/${kind}-committed.png` })
      await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
      const json = await page.getByLabel('Committed 3D JSON').textContent(), source = JSON.parse(json)
      const objects = [...source.modeling.objects, ...(source.shapes?.objects ?? [])]
      assert.ok(objects.length >= 2); assert.equal(new Set(objects.map(o => o.id)).size, objects.length)
      await page.getByRole('button', { name: 'Main Undo', exact: true }).click()
      assert.equal(JSON.parse(await page.getByLabel('Committed 3D JSON').textContent()).modeling.objects.length, 1)
      await page.getByRole('button', { name: 'Main Redo', exact: true }).click(); assert.equal(await page.getByLabel('Committed 3D JSON').textContent(), json)
      await page.getByRole('button', { name: 'Save & reopen source', exact: true }).click(); assert.equal(await page.getByLabel('Committed 3D JSON').textContent(), json)
      await page.getByRole('button', { name: 'Verify portable raster', exact: true }).click(); await expect(page.locator('p[role=status]')).toContainText('PASS')
      await expect(page.locator('#raster')).toHaveJSProperty('complete', true)
      await page.locator('#raster').screenshot({ path: `${output}/${kind}-raster.png` })
      await writeFile(`${output}/${kind}.model3d.json`, json)
      report.cases.push({ kind, status: 'passed', objects: objects.length, version: source.version })
      console.log(`PASS ${kind}`)
    } finally { await page.close() }
  }
  // Cancel every ownership boundary using native events and visible controls.
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  try {
    await page.goto(url); await page.getByRole('button', { name: 'Open mesh editor', exact: true }).click()
    await arm(page, 'box')
    const search = page.getByRole('searchbox', { name: 'Search 3D scene', exact: true })
    await search.fill('Box'); await search.press('Enter'); await expect(search).toBeFocused(); await search.clear(); await page.keyboard.press('Escape')
    report.cases.push({ keyboard: 'Armed creation preserves Enter in other panels', status: 'passed' })
    for (const action of ['Escape', 'right-click', 'blur', 'pointercancel', 'Select', 'workspace', 'document']) {
      await arm(page, 'box')
      const r = await page.locator('#model-detail-canvas').boundingBox(), x = r.x + r.width * .32, y = r.y + r.height * .81
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 90, y - 45, { steps: 4 }); await page.mouse.up()
      await expect(page.getByRole('button', { name: 'Apply & return', exact: true })).toBeDisabled()
      await expect(page.getByRole('treeitem', { name: 'Box', exact: true })).toHaveCount(1)
      if (action === 'Escape') await page.keyboard.press('Escape')
      if (action === 'right-click') await page.mouse.click(x + 90, y - 45, { button: 'right' })
      if (action === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      if (action === 'pointercancel') await page.locator('#model-detail-canvas').dispatchEvent('pointercancel', { pointerId: 1 })
      if (action === 'Select') await page.getByRole('button', { name: 'Select', exact: true }).click()
      if (action === 'workspace') {
        const nav = page.getByRole('navigation', { name: '3D workspace · Beta' })
        await nav.getByRole('button', { name: 'UV', exact: true }).click(); await nav.getByRole('button', { name: 'Modeling', exact: true }).click()
      }
      if (action === 'document') { await page.getByRole('button', { name: 'Save & reopen source', exact: true }).click(); await page.getByRole('button', { name: 'Open mesh editor', exact: true }).click() }
      await expect(page.getByRole('region', { name: '3D creation', exact: true })).toHaveCount(0)
      await expect(page.getByRole('treeitem', { name: 'Box', exact: true })).toHaveCount(1)
      await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
      await expect(page.getByRole('button', { name: 'Apply & return', exact: true })).toBeEnabled()
      report.cases.push({ cancel: action, status: 'passed', sourceUnchanged: true })
    }
    await page.getByRole('button', { name: 'Top view', exact: true }).press('Enter')
    await arm(page, 'cone')
    const r = await page.locator('#model-detail-canvas').boundingBox(), x = r.x + r.width * .32, y = r.y + r.height * .82
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 70, y - 35); await page.mouse.up()
    await expect(page.getByLabel('Creation height', { exact: true })).toHaveValue('0')
    await page.mouse.move(x + 70, y - 170, { steps: 8 }); await expect.poll(async () => Number(await page.getByLabel('Creation height', { exact: true }).inputValue())).toBeGreaterThan(0); const positive = Number(await page.getByLabel('Creation height', { exact: true }).inputValue())
    assert.ok(positive > 0)
    await page.mouse.move(x + 70, y + 15, { steps: 8 }); await expect.poll(async () => Number(await page.getByLabel('Creation height', { exact: true }).inputValue())).toBeLessThan(0); const negative = Number(await page.getByLabel('Creation height', { exact: true }).inputValue())
    assert.ok(negative < 0)
    await page.mouse.down(); await page.mouse.up(); await page.keyboard.press('Escape')
    await expect(page.getByRole('treeitem', { name: 'Cone', exact: true })).toBeVisible()
    report.cases.push({ kind: 'cone', profile: 'top-view signed-height fallback', positive, negative, status: 'passed' })
  } finally { await page.close() }
  assert.deepEqual(report.errors, [])
} finally { await browser.close(); await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)) }
