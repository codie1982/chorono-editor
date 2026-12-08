import assert from 'node:assert/strict'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const library = page => page.getByRole('region', { name: 'Content Library', exact: true })
const actions = page => library(page).getByRole('group', { name: 'Selected asset actions', exact: true })
const atlasCard = (page, name) => library(page).getByRole('list', { name: 'Folder contents', exact: true })
  .locator('button[data-library-item^="tile-atlas/"]').filter({ has: page.getByText(name, { exact: true }) })

/** Interact with the numeric field's commit path. Reimport never runs this
 * path because the ordinal grid remains the same as the selected source. */
async function numeric(dialog, label, value) {
  const field = dialog.getByRole('textbox', { name: label, exact: true })
  await field.fill(String(value))
  await field.press('Enter')
}

/** Sample the actual clipped preview on screen, including its pixel-scaled
 * frame selection. Reading the image bytes alone would miss a crop defect. */
async function previewColor(page, dialog) {
  const preview = dialog.getByRole('region', { name: 'Cell preview', exact: true })
  const cellImage = preview.getByRole('img', { name: 'Selected cell', exact: true })
  await page.waitForFunction(node => node.complete && node.naturalWidth > 0, await cellImage.elementHandle())
  const screenshot = await cellImage.locator('..').screenshot({ animations: 'disabled' })
  return page.evaluate(async data => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    return Array.from(ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data)
  }, screenshot.toString('base64'))
}

/** Evidence uses the two authored ordinal choices against the image decode
 * and visible preview, then returns the dialog to the first cell. */
async function verifyAtlasPreview(page, dialog, kind) {
  const image = dialog.getByRole('img', { name: 'Source atlas', exact: true })
  await page.waitForFunction(node => node.complete && node.naturalWidth > 0, await image.elementHandle())
  const dimensions = await image.evaluate(node => [node.naturalWidth, node.naturalHeight])
  const field = kind === 'sprite-sheet' ? 'Preview frame' : 'Preview tile'
  await numeric(dialog, field, 1)
  const first = await previewColor(page, dialog)
  await numeric(dialog, field, 2)
  const second = await previewColor(page, dialog)
  assert.notDeepEqual(first, second, 'Opening a different ordinal should crop a different swatch.')
  await numeric(dialog, field, 1)
  return { dimensions, swatches: [first, second] }
}

/** Preserve useful validation diagnostics on a failing native command. */
async function confirm(dialog, label) {
  await button(dialog, label).click()
  await Promise.race([
    dialog.waitFor({ state: 'hidden' }),
    dialog.getByRole('alert').first().waitFor().then(async () => {
      assert.fail(`${label} rejected the atlas. ${await dialog.getByRole('alert').allTextContents()}`)
    }),
  ])
}

/** Author an atlas from the actual Content Library Add menu. Also reopen the
 * imported card's preview to prove the atlas is read from committed source. */
export async function importTileAtlas(page, { kind, name, path, capturePreview }) {
  const role = kind === 'sprite-sheet' ? 'Sprite Sheet' : 'Tileset'
  await button(library(page).getByRole('group', { name: 'Content Library actions' }), 'Add').click()
  await page.getByRole('menuitem', { name: 'Get content', exact: true }).click()
  await page.getByRole('menuitem', { name: `Import ${role}…`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Import ${role}`, exact: true })
  await dialog.getByLabel('Source image', { exact: true }).setInputFiles(path)
  await dialog.getByRole('img', { name: 'Source atlas', exact: true }).waitFor()
  await dialog.getByRole('textbox', { name: 'Asset name', exact: true }).fill(name)
  await numeric(dialog, 'Columns', 2)
  await numeric(dialog, 'Rows', 1)
  const evidence = await verifyAtlasPreview(page, dialog, kind)
  await confirm(dialog, 'Import')
  await atlasCard(page, name).click()
  await button(actions(page), 'Preview').click()
  const preview = page.getByRole('dialog', { name: `${role} Preview`, exact: true })
  const reopened = await verifyAtlasPreview(page, preview, kind)
  assert.deepEqual(reopened, evidence, 'The saved card preview should use the imported grid and image.')
  await capturePreview?.()
  await button(preview, 'Close').click()
  return evidence
}

/** Replace a Tileset through the selected-card action and verify the pending
 * replacement while preserving the current atlas identity and grid. */
export async function reimportTileAtlas(page, { name, path, kind = 'tileset' }) {
  if (!await atlasCard(page, name).count()) {
    await button(library(page).getByRole('navigation', { name: 'Content Library location' }), 'Game').click()
    await library(page).getByRole('searchbox', { name: 'Search library assets' }).fill(name)
  }
  await atlasCard(page, name).click()
  await button(actions(page), 'Reimport…').click()
  const role = kind === 'sprite-sheet' ? 'sprite sheet' : 'tileset'
  const dialog = page.getByRole('dialog', { name: `Reimport ${role}`, exact: true })
  await dialog.getByLabel('Source image', { exact: true }).setInputFiles(path)
  await dialog.getByRole('img', { name: 'Source atlas', exact: true }).waitFor()
  const evidence = await verifyAtlasPreview(page, dialog, kind)
  await confirm(dialog, 'Reimport')
  return evidence
}
