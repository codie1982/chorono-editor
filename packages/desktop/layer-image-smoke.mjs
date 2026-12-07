import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'
import { chooseCommand, saveProject, smokePort } from './smoke.mjs'

const output = process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? fileURLToPath(new URL('../../build/desktop/', import.meta.url))
const executablePath = join(output, 'mac-arm64/Chorono Editor.app/Contents/MacOS/Chorono Editor')
const width = 640, height = 400
const swatch = '#336699', updated = '#ed5724', finalPaint = '#35945e'
const cards = [[128, 266], [478, 266]]
const allSurfaces = [...cards, [130, 110], [510, 110]]
const rect = (id, name, x) => ({
  id, name, type: 'shape', shape: 'rect', size: { width: 116, height: 92 },
  transform: { x, y: 220, anchorX: 58, anchorY: 46, rotationDeg: 0, scaleX: 1, scaleY: 1 },
  opacity: 1, style: { fill: { type: 'solid', color: '#cccccc' } },
})
const scene = {
  formatVersion: '1.0.0', mode: '2danimation',
  composition: { id: 'Image bridge scene', width, height, frameRate: 30, durationMs: 1200, backgroundColor: '#ffffff' },
  assets: [], layers: [rect('left', 'Left card', 70), rect('right', 'Right card', 420)],
  timelines: [{ id: 'main', name: 'Main', durationMs: 1200, autoplay: false, loop: false, tracks: [], layerIds: ['left', 'right'] }], parameters: [], bindings: [], triggers: [], initialState: {},
}

/** Release the isolated test profile after its disk assertions finish. */
async function closeFixture(application) {
  const child = application.process()
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit')
  await application.evaluate(({ app }) => { setImmediate(() => app.exit(0)) }).catch(() => undefined)
  await exited
}

/** Supply one disposable directory to the Electron project picker. */
async function pickFolder(application, folder) {
  await application.evaluate(({ dialog }, value) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [value] }
    }
  }, folder)
}

/** Wait for both displayed objects to sample the shared source. */
async function checkPaint(page, color, points = cards) {
  await page.waitForFunction(([width, height, hex, points]) => {
    const canvas = document.querySelector(`[data-testid="canvas-viewport"] canvas[width="${width}"][height="${height}"]`)
    if (!canvas) return false
    const rgb = hex.match(/[\da-f]{2}/g).map(channel => parseInt(channel, 16))
    const ctx = canvas.getContext('2d')
    return points.every(([x, y]) => {
      const pixel = ctx.getImageData(x, y, 1, 1).data
      return rgb.every((channel, i) => Math.abs(pixel[i] - channel) <= 3)
    })
  }, [width, height, color, points])
}

const profile = await mkdtemp(join(tmpdir(), 'chorono-layer-image-'))
let application
let page
try {
  const launch = async profile => electron.launch({ executablePath, timeout: 30_000,
    args: ['--user-data-dir=' + profile], env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: await smokePort() } })
  application = await launch(profile)
  page = await application.firstWindow()
  page.setDefaultTimeout(15_000)
  assert.equal(await application.evaluate(({ app }) => app.isPackaged), true)
  await page.getByRole('button', { name: 'Open editor', exact: true }).click()
  const loose = join(profile, 'image-bridge.chorono.json')
  await writeFile(loose, JSON.stringify(scene))
  const [open] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await open.setFiles(loose)
  const timeline = page.getByRole('tree', { name: 'Timeline layer hierarchy' })
  const select = name => timeline.getByRole('treeitem', { name, exact: true }).click()
  await timeline.getByRole('treeitem', { name: 'Left card', exact: true }).waitFor()

  await mkdir(join(profile, 'projects'))
  const destination = await realpath(join(profile, 'projects'))
  await chooseCommand(page, 'File', 'Save as Folder Project…')
  const home = page.getByRole('region', { name: 'Save as Folder Project', exact: true })
  await home.getByRole('textbox', { name: 'Project name' }).fill('Image bridge')
  await pickFolder(application, destination)
  await home.getByRole('button', { name: 'Choose Folder…' }).click()
  await home.getByText(destination, { exact: true }).waitFor()
  await home.getByRole('button', { name: 'Save Project Copy' }).click()
  await home.waitFor({ state: 'hidden' })
  await page.getByRole('list', { name: 'Project 2D viewports' }).getByRole('button', { name: 'Image bridge scene', exact: true }).click()
  const folder = join(destination, 'Image bridge')
  const manifest = JSON.parse(await readFile(join(folder, 'project.chorono.json'), 'utf8'))
  const imageFile = await page.evaluate(color => {
    const canvas = document.createElement('canvas')
    canvas.width = 3840
    canvas.height = 2160
    const context = canvas.getContext('2d')
    context.fillStyle = color
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  }, swatch)
  const bytes = Buffer.from(imageFile, 'base64')
  const imported = join(profile, 'Wide original.png')
  await writeFile(imported, bytes)

  const quick = page.getByRole('complementary', { name: 'Quick appearance' })
  const inProperties = page.locator(':not(.desktop-quick-appearance *)')
  const properties = page.getByRole('group', { name: 'Image assignment' }).and(inProperties)
  const propertiesFill = page.getByRole('combobox', { name: 'Fill Type', exact: true }).and(inProperties)
  const quickFill = quick.getByRole('combobox', { name: 'Fill type', exact: true })
  const texture = page.getByRole('region', { name: 'Texture Mode editor' })
  const fillTextureLayer = async () => {
    await texture.getByLabel('Image painting canvas', { exact: true }).click({ button: 'right' })
    await page.getByRole('menu', { name: 'Canvas actions', exact: true })
      .getByRole('menuitem', { name: 'Fill layer', exact: true }).click()
  }

  const viewport = page.getByTestId('canvas-viewport')
  const canvas = viewport.locator('canvas[width="640"][height="400"]').first()
  const location = async (x, y = 266) => {
    const box = await canvas.boundingBox()
    assert.ok(box)
    return { x: box.width * x / width, y: box.height * y / height }
  }
  const dump = () => saveProject(application, page, join(profile, 'assert-image.json'))

  await select('Left card')
  assert.equal(await quickFill.inputValue(), 'solid')
  assert.equal(await page.getByRole('group', { name: 'Image assignment' }).count(), 0)
  await quickFill.selectOption('image')
  await properties.waitFor()
  assert.equal(await propertiesFill.inputValue(), 'image')
  await quick.getByRole('button', { name: 'Assign Image', exact: true }).click()
  const [filePicker] = await Promise.all([page.waitForEvent('filechooser'), quick.getByRole('button', { name: 'Import from File…' }).click()])
  await filePicker.setFiles(imported)
  await quick.getByText('Wide original.png', { exact: true }).waitFor()
  const initial = (await dump()).layers[0].style.fill.image.assetId
  await select('Right card')
  assert.equal(await propertiesFill.inputValue(), 'solid')
  assert.equal(await properties.count(), 0)
  await propertiesFill.selectOption('image')
  await quick.getByRole('group', { name: 'Image assignment' }).waitFor()
  assert.equal(await quickFill.inputValue(), 'image')
  await properties.getByRole('button', { name: 'Assign Image', exact: true }).click()
  await properties.getByRole('combobox', { name: 'Choose project image' }).selectOption(initial)
  await checkPaint(page, swatch)
  await quickFill.selectOption('solid')
  await properties.waitFor({ state: 'hidden' })
  await propertiesFill.selectOption('image')
  await quick.getByText('Wide original.png', { exact: true }).waitFor()
  await checkPaint(page, swatch)
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(output, 'layer-image-fill.png'), animations: 'disabled' })

  await properties.getByRole('button', { name: 'New Image…' }).click()
  const dimensions = texture.getByRole('form', { name: 'New image document' })
  await dimensions.getByRole('spinbutton', { name: 'New image width' }).fill('320')
  await dimensions.getByRole('spinbutton', { name: 'New image height' }).fill('240')
  await dimensions.getByRole('button', { name: 'Create canvas' }).click()
  await texture.getByText('320 × 240 px', { exact: true }).waitFor()
  await fillTextureLayer()
  await texture.getByRole('button', { name: 'Apply & return' }).click()
  await texture.waitFor({ state: 'hidden' })
  await canvas.dblclick({ position: await location(478) })
  await texture.getByText('From Right card', { exact: true }).waitFor()
  await texture.getByText('320 × 240 px', { exact: true }).waitFor()
  await texture.getByRole('button', { name: 'Back to scene' }).click()
  await texture.waitFor({ state: 'hidden' })

  await propertiesFill.selectOption('solid')
  await chooseCommand(page, 'Window', 'Show Assets')
  const asset = page.locator(`[data-asset-id="${initial}"]`)
  await asset.dragTo(canvas, { targetPosition: await location(478) })
  await checkPaint(page, swatch)
  assert.equal(await quickFill.inputValue(), 'image')
  assert.equal(await propertiesFill.inputValue(), 'image')
  await select('Left card')
  await quickFill.selectOption('solid')
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  await writeFile(join(folder, 'assets/raw/Shared Project.png'), bytes)
  const tree = page.getByRole('region', { name: 'Project tree' })
  await tree.getByRole('button', { name: 'Project actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Refresh assets', exact: true }).click()
  await tree.getByRole('button', { name: 'Open Raw folder' }).click()
  const raw = tree.locator('[title="assets/raw/Shared Project.png"]')
  await raw.dragTo(canvas, { targetPosition: await location(128) })
  await quick.getByText('Shared Project.png', { exact: true }).waitFor()
  assert.equal(await propertiesFill.inputValue(), 'image')
  await raw.dragTo(canvas, { targetPosition: await location(478) })
  const assigned = await dump()
  const sharedId = assigned.layers[0].style.fill.image.assetId
  assert.equal(assigned.layers[1].style.fill.image.assetId, sharedId)
  assert.equal(assigned.assets.filter(asset => asset.name === 'Shared Project.png').length, 1)
  assert.equal(assigned.layers.length, 2)
  await canvas.dblclick({ position: await location(128) })
  await texture.getByText('From Left card · 2 layers use this image', { exact: true }).waitFor()
  await texture.getByText('3840 × 2160 px', { exact: true }).waitFor()
  await texture.getByLabel('Brush color').fill(updated)
  await fillTextureLayer()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(output, 'layer-image-texture.png'), animations: 'disabled' })
  await texture.getByRole('button', { name: 'Apply & return' }).click()
  await texture.waitFor({ state: 'hidden' })
  await checkPaint(page, updated)
  await chooseCommand(page, 'Edit', 'Undo')
  await checkPaint(page, swatch)
  await chooseCommand(page, 'Edit', 'Redo')
  await checkPaint(page, updated)
  const applied = await dump()
  assert.equal(applied.layers[0].style.fill.image.assetId, sharedId)
  assert.equal(applied.layers[1].style.fill.image.assetId, sharedId)
  assert.equal(applied.assets.find(asset => asset.id === sharedId).editableImage.width, 3840)

  await chooseCommand(page, 'Create', 'Spline Rectangle')
  const artboard = await canvas.boundingBox()
  assert.ok(artboard)
  const splineStart = await location(60, 58)
  const splineEnd = await location(202, 169)
  await page.mouse.move(artboard.x + splineStart.x, artboard.y + splineStart.y)
  await page.mouse.down()
  await page.mouse.move(artboard.x + splineEnd.x, artboard.y + splineEnd.y, { steps: 5 })
  await page.mouse.up()
  await chooseCommand(page, 'Tools', 'Select')
  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  await quick.getByRole('heading', { name: 'Spline Appearance', exact: true }).waitFor()
  await quickFill.selectOption('pattern')
  await quick.getByRole('button', { name: 'Assign Image', exact: true }).click()
  await quick.getByRole('combobox', { name: 'Choose project image' }).selectOption(sharedId)
  await quick.getByRole('combobox', { name: 'Image fit', exact: true }).selectOption('contain')
  const patternScale = quick.getByRole('textbox', { name: 'Pattern scale %', exact: true })
  await patternScale.fill('50')
  await patternScale.press('Enter')
  const spline = (await dump()).layers.find(layer => layer.type === 'spline')
  assert.ok(spline)
  assert.equal(spline.style.fill.image.assetId, sharedId)
  assert.equal(spline.style.fill.image.repeat, true)
  assert.equal(spline.style.fill.image.scale, .5)
  assert.equal(spline.style.fill.image.fit, 'contain')
  assert.equal(await page.getByRole('combobox', { name: 'Spline Fill Type', exact: true }).inputValue(), 'pattern')
  await quick.getByRole('button', { name: 'Edit Image…', exact: true }).click()
  await texture.getByText(`From ${spline.name} · 3 layers use this image`, { exact: true }).waitFor()
  await texture.getByText('3840 × 2160 px', { exact: true }).waitFor()
  await texture.getByRole('button', { name: 'Back to scene' }).click()
  await texture.waitFor({ state: 'hidden' })
  if (process.argv.includes('--screenshot')) {
    await page.getByRole('combobox', { name: 'Spline Fill Type', exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(output, 'spline-image-appearance.png'), animations: 'disabled' })
  }

  await chooseCommand(page, 'Create', 'Structured Grid')
  assert.equal((await dump()).layers.some(layer => layer.type === 'mesh2d'), false)
  await canvas.click({ position: await location(390, 30) })
  await chooseCommand(page, 'Tools', 'Select')
  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  const meshQuick = quick.getByRole('region', { name: 'Mesh texture', exact: true })
  const meshProperties = page.getByRole('region', { name: 'Mesh Appearance', exact: true }).and(inProperties)
  await quick.getByRole('heading', { name: 'Mesh Appearance', exact: true }).waitFor()
  assert.equal(await meshQuick.count(), 0)
  for (const [axis, value] of [['X', '390'], ['Y', '30']]) {
    const input = page.getByRole('textbox', { name: axis, exact: true }).and(inProperties)
    await input.fill(value)
    await input.press('Enter')
  }
  const baseMesh = (await dump()).layers.find(layer => layer.type === 'mesh2d')
  assert.ok(baseMesh)
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  await raw.dragTo(canvas, { targetPosition: await location(510, 110) })
  await meshQuick.getByText('Shared Project.png', { exact: true }).waitFor()
  await meshQuick.getByRole('combobox', { name: 'Texture sampling', exact: true }).selectOption('nearest')
  await meshQuick.getByRole('combobox', { name: 'Texture fit', exact: true }).selectOption('contain')
  assert.equal(await meshProperties.getByRole('combobox', { name: 'Texture fit', exact: true }).inputValue(), 'contain')
  assert.equal(await meshProperties.getByRole('combobox', { name: 'Texture sampling', exact: true }).inputValue(), 'nearest')
  await meshProperties.getByRole('button', { name: 'New Image…', exact: true }).click()
  await dimensions.getByRole('button', { name: 'Create canvas' }).click()
  await texture.getByText('240 × 160 px', { exact: true }).waitFor()
  await fillTextureLayer()
  await texture.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await texture.waitFor({ state: 'hidden' })
  await meshQuick.getByText(`${baseMesh.name} image`, { exact: true }).waitFor()
  await meshQuick.getByRole('button', { name: 'Assign Image', exact: true }).click()
  const meshPicker = meshQuick.getByRole('combobox', { name: 'Texture asset', exact: true })
  await meshPicker.selectOption('')
  assert.equal(await meshQuick.getByRole('button', { name: 'Edit Image…', exact: true }).count(), 0)
  if (await meshPicker.count() === 0) {
    await meshQuick.getByLabel('Fill type').selectOption('image')
    await meshQuick.getByRole('button', { name: 'Assign Image', exact: true }).click()
  }
  await meshPicker.selectOption(sharedId)
  const texturedMesh = (await dump()).layers.find(layer => layer.id === baseMesh.id)
  assert.deepEqual(texturedMesh.mesh2d.geometry, baseMesh.mesh2d.geometry)
  assert.equal(texturedMesh.mesh2d.appearance.textureAssetId, sharedId)
  assert.equal(texturedMesh.mesh2d.appearance.sampling, 'nearest')
  assert.equal(texturedMesh.mesh2d.appearance.textureTransform.fit, 'contain')
  await checkPaint(page, updated, allSurfaces)
  if (process.argv.includes('--screenshot')) {
    await meshProperties.getByRole('button', { name: 'Edit Image…', exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(output, 'mesh2d-image-appearance.png'), animations: 'disabled' })
  }
  await canvas.dblclick({ position: await location(510, 110) })
  await texture.getByText(`From ${baseMesh.name} · 4 layers use this image`, { exact: true }).waitFor()
  await texture.getByText('3840 × 2160 px', { exact: true }).waitFor()
  await texture.getByLabel('Brush color').fill(finalPaint)
  await fillTextureLayer()
  await texture.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await texture.waitFor({ state: 'hidden' })
  await checkPaint(page, finalPaint, allSurfaces)
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(820, 560))
  await page.waitForFunction(() => innerWidth === 820 && innerHeight === 560)
  await meshQuick.getByRole('button', { name: 'Edit Image…', exact: true }).focus()
  assert.ok(await quick.evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1))
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)

  await chooseCommand(page, 'File', 'Save Project')
  await page.getByText('Project saved', { exact: false }).first().waitFor()
  const stored = JSON.parse(await readFile(join(folder, manifest.entry), 'utf8'))
  assert.equal(stored.layers[1].style.fill.image.assetId, sharedId)
  await closeFixture(application)
  application = await launch(join(profile, 'reopened'))
  const reopened = await application.firstWindow()
  await pickFolder(application, folder)
  await reopened.getByRole('button', { name: 'Open Project Folder…', exact: true }).click()
  await reopened.getByRole('list', { name: 'Project 2D viewports' }).getByRole('button', { name: 'Image bridge scene', exact: true }).click()
  await checkPaint(reopened, finalPaint, allSurfaces)
  console.log('Spline pattern, Mesh2D texture controls, stable mesh geometry, and mixed-layer 4K source editing verified.')
  console.log('Fill Type → Image in both inspectors, Assets and Project drops, shared 4K Texture Mode, Undo/Redo and folder reopen verified.')

  page = reopened
  const restoredTimeline = reopened.getByRole('tree', { name: 'Timeline layer hierarchy' })
  const restoredLeft = restoredTimeline.getByRole('treeitem', { name: 'Left card', exact: true })
  const restoredRight = restoredTimeline.getByRole('treeitem', { name: 'Right card', exact: true })
  const deletion = reopened.getByRole('dialog', { name: 'Delete layers and linked media?', exact: true })
  await restoredLeft.click()
  await chooseCommand(reopened, 'Edit', 'Delete')
  await deletion.getByRole('list', { name: 'Media that will be kept' }).getByText('Shared Project.png', { exact: false }).waitFor()
  assert.equal(await deletion.getByRole('button', { name: 'Delete layers and remove media', exact: true }).count(), 0)
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).press('Escape')
  await deletion.waitFor({ state: 'hidden' })
  await restoredLeft.waitFor()

  await restoredRight.click()
  const restoredQuick = reopened.getByRole('complementary', { name: 'Quick appearance' })
  await restoredQuick.getByRole('button', { name: 'Assign Image', exact: true }).click()
  await restoredQuick.getByRole('combobox', { name: 'Choose project image' }).selectOption(initial)
  await chooseCommand(reopened, 'Edit', 'Delete')
  await deletion.getByRole('list', { name: 'Media you can remove' }).getByText('Wide original.png', { exact: true }).waitFor()
  await deletion.getByRole('button', { name: 'Delete layers only', exact: true }).click()
  await restoredRight.waitFor({ state: 'hidden' })
  assert.ok((await dump()).assets.some(asset => asset.id === initial))
  await chooseCommand(reopened, 'Edit', 'Undo')
  await restoredRight.click()
  await chooseCommand(reopened, 'Edit', 'Delete')
  const remove = deletion.getByRole('button', { name: 'Delete layers and remove media', exact: true })
  await remove.waitFor()
  if (process.argv.includes('--screenshot')) await reopened.screenshot({ path: join(output, 'linked-media-delete.png'), animations: 'disabled' })
  await remove.click()
  await restoredRight.waitFor({ state: 'hidden' })
  const removed = await dump()
  assert.ok(!removed.layers.some(layer => layer.id === 'right'))
  assert.ok(!removed.assets.some(asset => asset.id === initial))
  assert.ok(removed.assets.some(asset => asset.id === sharedId))
  assert.deepEqual(await readFile(imported), bytes)
  await chooseCommand(reopened, 'Edit', 'Undo')
  await restoredRight.waitFor()
  assert.ok((await dump()).assets.some(asset => asset.id === initial))
  await restoredRight.click()
  await chooseCommand(reopened, 'Edit', 'Cut')
  await restoredRight.waitFor({ state: 'hidden' })
  assert.equal(await deletion.count(), 0)
  assert.ok((await dump()).assets.some(asset => asset.id === initial))
  console.log('Linked media keep, remove, cancel, shared protection, Undo and Cut verified.')
} catch (error) {
  await page?.screenshot({ path: join(output, 'layer-image-failure.png') }).catch(() => undefined)
  throw error
} finally {
  if (application) await closeFixture(application)
  await rm(profile, { recursive: true, force: true })
}
