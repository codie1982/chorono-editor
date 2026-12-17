import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { enterNumber, finishNumericPrimitive } from './smoke.mjs'

/** On an open disposable 2D scene, add a real 3D source, create a visible
 * box with a camera, render 100 × 100 px, and switch between live and saved
 * pictures. The selected rendered frame remains available for save checks. */
export async function exercisePreview(page, chooseCommand, output) {
  const button = (root, name) => root.getByRole('button', { name, exact: true })
  const select = (root, name) => root.getByRole('combobox', { name, exact: true })
  const region = name => page.getByRole('region', { name, exact: true })
  const panel = region('3D Preview settings')
  const layer = page.getByRole('tree', { name: 'Timeline layer hierarchy' }).getByRole('treeitem', { name: /Empty 3D Scene/ })
  const open = async () => {
    await layer.waitFor()
    if (!await panel.isVisible()) {
      const tab = page.locator('[data-dock-tab="modelPreview"]')
      if (await tab.isVisible()) await tab.click()
      if (!await panel.isVisible()) {
        const launch = button(page, 'Open 3D Preview').first()
        if (!await launch.isVisible()) await layer.click()
        if (!await panel.isVisible()) await launch.click()
      }
    }
    await panel.waitFor()
  }
  await chooseCommand(page, 'Create', 'Empty 3D Scene')
  await open()
  assert.equal(await button(panel, 'Quick Render').count(), 0)
  await button(panel, 'Open 3D editor').click()
  const navigation = page.getByRole('navigation', { name: '3D workspace · Beta', exact: true })
  await navigation.waitFor()
  await chooseCommand(page, 'Create', 'Box')
  await finishNumericPrimitive(page)
  const chooser = select(navigation, '3D workspace')
  if (await chooser.isVisible()) await chooser.selectOption({ label: 'Render' })
  else await button(navigation, 'Render').click()
  const render = region('Chorono Render settings')
  await button(region('Camera and frame'), 'Add Camera from View').click()
  for (const name of ['Width (px)', 'Height (px)']) await enterNumber(render.getByRole('textbox', { name, exact: true }), 100)
  await button(page, 'Apply & return').click()
  await open()
  const source = select(panel, '3D box picture source')
  const lock = panel.getByText('Locked · 100 × 100 px', { exact: true })
  await source.selectOption('view:perspective')
  // Move the embedding box entirely outside the camera's 100 × 100 output
  // coordinates. This must not suppress demand for the camera's own model.
  await page.locator('[data-dock-tab="properties"]').click()
  for (const [axis, value] of [['X', 500], ['Y', 300]]) {
    await enterNumber(page.getByRole('textbox', { name: axis, exact: true }), value)
  }
  await open()
  await select(panel, 'Render quality').selectOption('draft')
  await button(panel, 'Quick Render').click()
  await button(panel, 'Cancel').click()
  assert.equal(await source.inputValue(), 'view:perspective')
  assert.equal(await panel.getByRole('progressbar').count(), 0)
  await button(panel, 'Quick Render').click()
  await select(panel, 'Quick Render camera').selectOption({ label: 'Camera 1' })
  await button(panel, 'Lock and render').click()
  await lock.waitFor()
  const image = panel.getByRole('img', { name: 'Current 3D render', exact: true })
  await image.waitFor({ timeout: 60_000 })
  const pixels = await image.evaluate(async img => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')
    context.drawImage(img, 0, 0)
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    let opaque = 0, transparent = 0
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 128) opaque++
      if (data[i] === 0) transparent++
    }
    return { width: canvas.width, height: canvas.height, opaque, transparent }
  })
  assert.equal(pixels.width, 100)
  assert.equal(pixels.height, 100)
  assert.ok(pixels.opaque && pixels.transparent, JSON.stringify(pixels))
  assert.equal(await source.inputValue(), 'image')
  const savedId = await select(panel, '3D box image asset').inputValue()
  assert.ok(savedId)
  const floating = button(page, 'Close appearance panel')
  if (await floating.isVisible()) await floating.click()
  await page.getByTitle('View / fit options').click()
  await page.getByRole('button', { name: /^Fit to view/ }).click()
  // Compare the opaque part of the actual composite with the downloaded
  // PNG. A populated result card alone cannot detect a blank 2D canvas.
  await page.waitForFunction(img => {
    const artboard = document.querySelector('[data-testid="canvas-viewport"] canvas[width="1920"][height="1080"]')
    if (!artboard || !img.complete) return false
    const reference = document.createElement('canvas')
    reference.width = reference.height = 100
    const context = reference.getContext('2d')
    context.drawImage(img, 0, 0)
    const expected = context.getImageData(0, 0, 100, 100).data
    const actual = artboard.getContext('2d').getImageData(500, 300, 100, 100).data
    let compared = 0, matching = 0
    for (let i = 0; i < expected.length; i += 4) {
      if (expected[i + 3] !== 255) continue
      compared++
      if ([0, 1, 2, 3].every(c => Math.abs(expected[i + c] - actual[i + c]) <= 2)) matching++
    }
    return compared > 100 && matching >= compared * .98
  }, await image.elementHandle())
  await image.scrollIntoViewIfNeeded()
  if (output) {
    await mkdir(output, { recursive: true })
    await page.screenshot({ path: join(output, 'round3-preview.png') })
  }
  await button(panel, 'Live Preview').click()
  assert.match(await source.inputValue(), /^camera:/)
  await source.selectOption('view:perspective')
  await lock.waitFor({ state: 'hidden' })
  await button(panel, 'Use Render').first().click()
  await image.waitFor()
  await lock.waitFor()
  assert.equal(await select(panel, '3D box image asset').inputValue(), savedId)
  assert.equal(await layer.count(), 1)
  console.log('3D Preview verified. Camera, cancel, lock, rendered PNG, live view and asset reuse.', pixels)
}
