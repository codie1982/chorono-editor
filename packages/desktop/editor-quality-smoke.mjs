import assert from 'node:assert/strict'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'
import { chooseCommand, saveProject, smokePort, smokeProfileArgs } from './smoke.mjs'
import { armLoopGlb } from './fixtures/arm-loop-glb.mjs'

const output = process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? fileURLToPath(new URL('../../build/desktop/', import.meta.url))
const executablePath = join(output, 'mac-arm64/Chorono Editor.app/Contents/MacOS/Chorono Editor')
const width = 600, height = 400, durationMs = 2000
const at = (x, y) => ({ x, y, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 })
const rect = (id, name, x, y) => ({
  id, name, type: 'shape', shape: 'rect', transform: at(x, y), size: { width: 120, height: 80 },
  opacity: 1, style: { fill: { type: 'solid', color: '#2696ef' } },
})
const source = {
  formatVersion: '1.0.0', mode: '2danimation',
  composition: { id: 'Viewport QA', width, height, durationMs, frameRate: 30, backgroundColor: '#eeeeee' },
  assets: [], layers: [rect('hero', 'Manual card', 100, 85), rect('auto', 'Auto card', 370, 85),
    rect('rec', 'Record card', 100, 230),
    { ...rect('resize', 'Resize card', 365, 228), size: { width: 100, height: 60 }, transform: { ...at(365, 228), anchorX: 50, anchorY: 30 } },
    { id: 'line', name: 'Horizontal path', type: 'path', transform: at(35, 350), opacity: 1,
      path: { anchors: [{ x: 0, y: 0, pointType: 'corner' }, { x: 500, y: 0, pointType: 'corner' }], closed: false } }],
  timelines: [{ id: 'quality', name: 'Motion', durationMs, autoplay: false, loop: false,
    tracks: [], layerIds: ['hero', 'auto', 'rec', 'resize', 'line'] }], parameters: [], bindings: [], triggers: [], initialState: {},
}

/** Assert portable source from the real Electron menu, never renderer state. */
function xKeys(scene, id) {
  return scene.timelines.flatMap(timeline => timeline.tracks
    .filter(track => track.target === 'layers.' + id + '.transform.x').flatMap(track => track.keyframes))
}

/** A pixel displacement inside the real composition canvas, with mouse events. */
async function moveCard(page, viewport, x, y, dx, dy) {
  const canvas = await viewport.locator('canvas[width="600"][height="400"]').first().boundingBox()
  assert.ok(canvas, 'missing artboard')
  const startX = canvas.x + canvas.width * x / width, startY = canvas.y + canvas.height * y / height
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + canvas.width * dx / width, startY + canvas.height * dy / height, { steps: 5 })
  await page.mouse.up()
}

/** Use the existing inspector, dock and application settings entry points. */
async function settingsAndDock(application, page, viewport, profile) {
  const dock = page.locator('[data-dock-tab="properties"]').locator('..')
  assert.deepEqual(await dock.locator('[data-dock-tab]').evaluateAll(tabs => tabs.map(tab => tab.dataset.dockTab)),
    ['properties', 'geometryEdit', 'destruction'])
  await chooseCommand(page, 'Window', 'Show Physics')
  await page.locator('[data-dock-tab="physicsSimulations"]').waitFor()
  await chooseCommand(page, 'Window', 'Settings…')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Viewport' }).click()
  assert.equal(await settings.locator('#settings-2d-motion-path').isChecked(), true)
  await settings.getByRole('tab', { name: 'Snap & Grid' }).click()
  const snapping = settings.locator('#settings-snap-enabled')
  await snapping.uncheck()
  assert.equal(await snapping.isChecked(), false)
  await settings.getByRole('tab', { name: 'Layout' }).click()
  await settings.getByRole('button', { name: 'Reset Panel Layout' }).click()
  await settings.getByRole('tab', { name: 'Files & Backup' }).click()
  const defaultFolder = await realpath(await mkdtemp(join(profile, 'pref-project-folder-')))
  await application.evaluate(({ dialog }, path) => {
    const open = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = open
      return { canceled: false, filePaths: [path] }
    }
  }, defaultFolder)
  await settings.getByRole('button', { name: 'Choose Folder…' }).click()
  await settings.getByText(defaultFolder, { exact: true }).waitFor()
  await settings.getByRole('tab', { name: 'Shortcuts' }).click()
  await settings.getByText('Cut Layers', { exact: true }).waitFor()
  await settings.getByRole('tab', { name: 'Snap & Grid' }).click()
  await snapping.uncheck()
  await page.screenshot({ path: join(output, 'qa-settings.png') })
  await settings.getByRole('button', { name: 'Close' }).click()
  assert.equal(await page.locator('[data-dock-tab="physicsSimulations"]').count(), 0)
  const gear = viewport.getByRole('button', { name: 'View options' })
  await gear.click()
  const projection = viewport.getByRole('combobox', { name: 'Viewport projection' })
  await projection.waitFor()
  const depth = viewport.getByRole('button', { name: '2.5D viewport settings', exact: true })
  await depth.waitFor({ state: 'hidden' })
  await projection.selectOption('perspective')
  await depth.waitFor()
  await projection.selectOption('flat2d')
  await depth.waitFor({ state: 'hidden' })
  await page.screenshot({ path: join(output, 'qa-viewport.png') })
  await gear.click()
  console.log('2D dock, settings/default folder, shortcuts and viewport view control verified.')
}

/** The same tools move to each perimeter edge, including horizontal layouts. */
async function exerciseToolDock(page) {
  const rail = page.getByRole('complementary', { name: 'Viewport tool rail' })
  const toolbar = rail.getByRole('toolbar', { name: '2D viewport tools' })
  const grip = rail.getByRole('button', { name: 'Move viewport tools' })
  const area = rail.locator('..')
  assert.equal(await area.getAttribute('data-tool-edge'), 'left')
  const bounds = await area.boundingBox()
  assert.ok(bounds)
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
  const targets = [
    ['right', bounds.x + bounds.width - 10, center.y, 'vertical'],
    ['top', center.x, bounds.y + 10, 'horizontal'],
    ['bottom', center.x, bounds.y + bounds.height - 10, 'horizontal'],
    ['left', bounds.x + 10, center.y, 'vertical'],
  ]
  for (const [edge, x, y, orientation] of targets) {
    const start = await grip.boundingBox()
    assert.ok(start)
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 6 })
    await page.mouse.up()
    assert.equal(await area.getAttribute('data-tool-edge'), edge)
    assert.equal(await toolbar.getAttribute('aria-orientation'), orientation)
  }
  await grip.press('ArrowRight')
  assert.equal(await area.getAttribute('data-tool-edge'), 'right')
  assert.equal(await page.evaluate(() => localStorage.getItem('chorono.desktop.viewport-tool-edge')), 'right')
  await grip.press('ArrowLeft')
}

/** Check panel gestures and selection-independent dismissal on the real dock. */
async function exerciseAppearanceWindow(application, page, viewport, select) {
  await select('Resize card')
  const panel = page.getByRole('complementary', { name: 'Quick appearance' })
  const header = panel.locator('header')
  const grip = panel.getByRole('button', { name: 'Close appearance panel' })
  const reopen = page.getByRole('button', { name: 'Show quick appearance' })
  await grip.waitFor()
  const original = await panel.boundingBox(), view = await viewport.boundingBox()
  assert.ok(original && view)
  await header.click({ position: { x: 10, y: 12 } })
  assert.deepEqual(await panel.boundingBox(), original, 'a header click leaves the panel open and in place')
  const move = async (x, y) => {
    const box = await header.boundingBox()
    assert.ok(box)
    await page.mouse.move(box.x + 10, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 8 })
    await page.mouse.up()
    await panel.waitFor()
  }

  await move(150, 490)
  const moved = await panel.boundingBox()
  assert.ok(moved && moved.x < view.x, 'the panel can pass over the left dock')
  await page.screenshot({ path: join(output, 'qa-floating-appearance.png'), animations: 'disabled' })
  await grip.click({ button: 'right' })
  const reset = await panel.boundingBox()
  assert.ok(reset && Math.abs(reset.x - original.x) <= 1 && Math.abs(reset.y - original.y) <= 1)

  await grip.press('ArrowRight')
  assert.ok(Math.abs((await panel.boundingBox()).x - original.x - 12) < 1)
  await grip.press('Home')
  assert.ok(Math.abs((await panel.boundingBox()).x - original.x) <= 1)

  await move(1422, 875)
  const nativeWindow = await application.browserWindow(page)
  const originalSize = await nativeWindow.evaluate(window => window.getContentSize())
  await nativeWindow.evaluate(window => window.setContentSize(820, 560))
  await page.waitForFunction(() => window.innerWidth <= 820 && window.innerHeight <= 560)
  await page.waitForFunction(() => {
    const panel = document.querySelector('.desktop-quick-appearance')
    if (!panel) return false
    const box = panel.getBoundingClientRect()
    return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight
  })
  await nativeWindow.evaluate((window, [width, height]) => window.setContentSize(width, height), originalSize)
  await page.waitForFunction(([width, height]) => window.innerWidth === width && window.innerHeight === height, originalSize)
  await grip.click({ button: 'right' })
  const defaultAnchor = await panel.boundingBox()
  assert.ok(defaultAnchor)
  await move(150, 490)

  await grip.click()
  await panel.waitFor({ state: 'hidden' })
  const reopenAnchor = await reopen.boundingBox()
  assert.ok(reopenAnchor && Math.abs(reopenAnchor.x - defaultAnchor.x) <= 1 && Math.abs(reopenAnchor.y - defaultAnchor.y) <= 1,
    'the collapsed button uses the automatic position after the panel has moved')
  assert.ok(await reopen.evaluate(button => button === document.activeElement))
  await page.screenshot({ path: join(output, 'qa-appearance-reopen.png'), animations: 'disabled' })
  await select('Manual card')
  assert.equal(await panel.count(), 0)
  const otherAnchor = await reopen.boundingBox()
  assert.ok(otherAnchor && Math.hypot(otherAnchor.x - reopenAnchor.x, otherAnchor.y - reopenAnchor.y) > 10,
    'the collapsed button follows the active selection')
  await select('Resize card')
  const artboard = viewport.locator('canvas[width="600"][height="400"]').first()
  const canvasBox = await artboard.boundingBox()
  assert.ok(canvasBox)
  const context = page.getByRole('menuitem', { name: 'Show Quick Appearance', exact: true })
  await page.mouse.click(canvasBox.x + canvasBox.width * 389 / width, canvasBox.y + canvasBox.height * 248 / height, { button: 'right' })
  await context.click()
  await grip.waitFor()
  const menuOpenedPanel = await panel.boundingBox()
  assert.ok(menuOpenedPanel && Math.abs(menuOpenedPanel.x - defaultAnchor.x) <= 1 && Math.abs(menuOpenedPanel.y - defaultAnchor.y) <= 1)
  await grip.press('Enter')
  await panel.waitFor({ state: 'hidden' })
  await artboard.click({ position: { x: canvasBox.width * 305 / width, y: canvasBox.height * 170 / height }, button: 'right' })
  await context.click()
  await grip.waitFor()
  await grip.click()
  const finalAnchor = await reopen.boundingBox()
  assert.ok(finalAnchor)
  await reopen.click()
  await grip.waitFor()
  const reopenedPanel = await panel.boundingBox()
  assert.ok(reopenedPanel && Math.abs(reopenedPanel.x - finalAnchor.x) <= 1 && Math.abs(reopenedPanel.y - finalAnchor.y) <= 1,
    'the panel opens from the position of its collapsed button')
  assert.ok(await grip.evaluate(button => button === document.activeElement))

  const agentRow = page.getByRole('menuitem', { name: 'Agent', exact: true })
  const editSelection = page.getByRole('menuitem', { name: 'Edit this selection…', exact: true })
  const openAgentMenu = async () => {
    await page.mouse.click(canvasBox.x + canvasBox.width * 389 / width, canvasBox.y + canvasBox.height * 248 / height, { button: 'right' })
    await agentRow.hover()
    await editSelection.waitFor()
  }
  await openAgentMenu()
  await page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name: 'File', exact: true }).click()
  await agentRow.waitFor({ state: 'hidden' })
  await editSelection.waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await openAgentMenu()
  await page.keyboard.press('Escape')
  await agentRow.waitFor({ state: 'hidden' })
  await editSelection.waitFor({ state: 'hidden' })
  await openAgentMenu()
  await editSelection.click()
  await page.getByText('MCP connection required', { exact: true }).waitFor()
  console.log('Appearance header drag, edge clamp, X close/reset, submenu dismissal and English MCP warning verified.')
}

/** Verify the center in the drawn frame, the serialized source and Undo. */
async function exerciseResizeAndAppearance(page, viewport, select, save) {
  await select('Resize card')
  const nw = viewport.locator('[data-handle="nw"]')
  const se = viewport.locator('[data-handle="se"]')
  const pivot = viewport.getByRole('img', { name: 'Object origin / rotation center', exact: true })
  const point = async locator => {
    const value = await locator.boundingBox()
    assert.ok(value)
    return { x: value.x + value.width / 2, y: value.y + value.height / 2 }
  }
  const checkCenter = async () => {
    const first = await point(nw), opposite = await point(se), center = await point(pivot)
    assert.ok(Math.abs(center.x - (first.x + opposite.x) / 2) <= 2)
    assert.ok(Math.abs(center.y - (first.y + opposite.y) / 2) <= 2)
  }
  const handle = await point(se)
  await page.mouse.move(handle.x, handle.y)
  await page.mouse.down()
  await page.mouse.move(handle.x + 42, handle.y + 18, { steps: 6 })
  await checkCenter()
  await page.mouse.up()
  await checkCenter()
  const resized = (await save()).layers.find(layer => layer.id === 'resize')
  assert.ok(resized.size.width > 100 && resized.size.height > 60)
  assert.equal(resized.transform.anchorX, resized.size.width / 2)
  assert.equal(resized.transform.anchorY, resized.size.height / 2)
  await chooseCommand(page, 'Edit', 'Undo')
  await checkCenter()

  const appearance = page.getByRole('complementary', { name: 'Quick appearance' })
  await appearance.getByRole('heading', { name: 'Shape Appearance' }).waitFor()
  await appearance.getByLabel('Fill type').selectOption('radial')
  assert.ok(await appearance.locator('.quick-appearance-fields').evaluate(element =>
    element.scrollWidth <= element.clientWidth + 1 && [...element.querySelectorAll('select,input,button')].every(child =>
      child.getBoundingClientRect().right <= element.getBoundingClientRect().right + 1)))
  await chooseCommand(page, 'Edit', 'Undo')
  await appearance.getByLabel('Fill type').selectOption('gradient')
  const gradient = viewport.getByTestId('gradient-angle-handle')
  const start = await point(gradient), center = await point(pivot)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(center.x + 46, center.y + 12, { steps: 5 })
  await page.mouse.up()
  const painted = (await save()).layers.find(layer => layer.id === 'resize')
  assert.equal(painted.style.fill.type, 'gradient')
  assert.notEqual(painted.style.fill.gradient.angle, 90)
  assert.equal(await appearance.getByText('Drop Shadow', { exact: true }).count(), 0)
  assert.equal(painted.effectsChain?.length ?? 0, 0)
  assert.notEqual(await appearance.evaluate(element => getComputedStyle(element).boxShadow), 'none')
  for (const toast of await page.getByRole('alert').filter({ hasText: 'Exported' }).getByTitle('Dismiss').all()) {
    await toast.click({ timeout: 750 }).catch(() => undefined)
  }
  await appearance.evaluate(element => { element.scrollTop = 0 })
  await testGradientHandles(page, viewport, appearance, save, point)
  assert.ok(await appearance.evaluate(element => element.scrollWidth <= element.clientWidth + 1))
  for (const toast of await page.getByRole('alert').filter({ hasText: 'Exported' }).getByTitle('Dismiss').all()) {
    await toast.click({ timeout: 750 }).catch(() => undefined)
  }
  await page.screenshot({ path: join(output, 'qa-quick-appearance.png'), animations: 'disabled' })
  await select('Resize card')
  await appearance.getByLabel('Fill type').selectOption('solid')

  await chooseCommand(page, 'Create', 'Spline Rectangle')
  const box = await viewport.locator('canvas[width="600"][height="400"]').first().boundingBox()
  assert.ok(box, 'missing artboard for spline drawing')
  const x = box.x + box.width * 235 / width, y = box.y + box.height * 270 / height
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + box.width * 60 / width, y + box.height * 50 / height, { steps: 6 })
  await page.mouse.up()
  await viewport.getByRole('status', { name: 'Viewport spline edit mode' }).filter({ hasText: 'Object' }).waitFor()
  await page.getByRole('tab', { name: 'Edit & Modifiers', exact: true }).click()
  await page.getByRole('button', { name: 'Exit Edit Mode', exact: true }).first().click()
  await appearance.getByRole('heading', { name: 'Spline Appearance' }).waitFor()
  await appearance.getByLabel('Line cap').selectOption('square')
  assert.equal((await save()).layers.find(layer => layer.type === 'spline').style.stroke.lineCap, 'square')
  await appearance.getByLabel('Fill type').selectOption('radial')
  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  await viewport.locator('svg[aria-label="Fill gradient guide"]').getByRole('slider', { name: 'Gradient stop 1', exact: true }).waitFor()
  assert.equal(await page.getByRole('combobox', { name: 'Spline Fill Type' }).inputValue(), 'radial')
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')

  await select('Resize card')
  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: 'Create Mesh2D from closed shape' }).count(), 0)
  const topLeft = await point(nw), bottomRight = await point(se)
  await page.mouse.click(topLeft.x + (bottomRight.x - topLeft.x) * 0.3,
    topLeft.y + (bottomRight.y - topLeft.y) * 0.3, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Convert', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Convert 2D Mesh', exact: true }).click()
  await appearance.getByRole('heading', { name: 'Mesh Appearance' }).waitFor()
  const meshTexture = appearance.getByRole('region', { name: 'Mesh texture' })
  assert.equal(await meshTexture.count(), 0)
  await appearance.getByLabel('Fill type').selectOption('image')
  await meshTexture.getByRole('button', { name: 'Assign Image', exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Edit & Modifiers', exact: true }).click()
  const vertex = page.getByRole('button', { name: 'Mesh vertex mode', exact: true })
  await vertex.click()
  await page.getByText('MESH EDIT · Vertex', { exact: true }).waitFor()
  await vertex.click()
  await page.getByText('MESH EDIT · Vertex', { exact: true }).waitFor({ state: 'hidden' })
  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  assert.equal(await appearance.getByLabel('Line cap').count(), 0)
  assert.ok((await save()).layers.some(layer => layer.type === 'mesh2d'))
  await appearance.getByLabel('Fill type').selectOption('diamond')
  await viewport.locator('svg[aria-label="Fill gradient guide"]').getByRole('slider', { name: 'Gradient stop 1', exact: true }).waitFor()
  await page.locator('[aria-label="Gradient ramp"]:not(.desktop-quick-appearance *)').waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await select('Resize card')
  await chooseCommand(page, 'Window', 'Settings…')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'General', exact: true }).click()
  await settings.locator('#settings-2d-quick-appearance').uncheck()
  await settings.getByRole('button', { name: 'Close' }).click()
  assert.equal(await appearance.count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('chorono.desktop.quick-appearance')), 'off')
  console.log('Four toolbar positions, centered resize and shape/spline/mesh quick appearance verified.')
}

/** Check source and shared handles without depending on internal React state. */
async function testGradientHandles(page, viewport, appearance, save, point) {
  const guide = viewport.locator('svg[aria-label="Fill gradient guide"]')
  const ramp = page.locator('[aria-label="Gradient ramp"]:not(.desktop-quick-appearance *)')
  const quickRamp = appearance.getByRole('group', { name: 'Gradient ramp' })
  const stop = (host, number) => host.getByRole('slider', { name: 'Gradient stop ' + number, exact: true })
  const midpoint = (host, number) => host.getByRole('slider', { name: 'Gradient midpoint after stop ' + number, exact: true })
  const value = async handle => Number(await handle.getAttribute('aria-valuenow'))
  const drag = async (from, to, preview) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 7 })
    if (preview) await preview()
    await page.mouse.up()
  }

  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  const first = await point(stop(guide, 1)), last = await point(stop(guide, 2))
  const interpolate = fraction => ({ x: first.x + (last.x - first.x) * fraction, y: first.y + (last.y - first.y) * fraction })
  await drag(await point(midpoint(guide, 1)), interpolate(0.71), async () => {
    assert.ok(Math.abs(await value(midpoint(ramp, 1)) - 71) <= 2)
  })
  assert.ok(Math.abs(await value(midpoint(ramp, 1)) - 71) <= 2)
  await chooseCommand(page, 'Edit', 'Undo')
  assert.equal(await value(midpoint(guide, 1)), 50)
  const insert = interpolate(0.27)
  await page.mouse.click(insert.x, insert.y)
  assert.ok(Math.abs(await value(stop(guide, 3)) - 27) <= 2)
  assert.equal(await value(stop(ramp, 3)), await value(stop(quickRamp, 3)))

  await stop(ramp, 3).scrollIntoViewIfNeeded()
  const from = await point(stop(ramp, 3))
  await drag(from, { x: from.x + 25, y: from.y }, async () => {
    assert.ok(await value(stop(guide, 3)) > 30)
  })
  assert.ok(await value(stop(guide, 3)) > 30)
  await chooseCommand(page, 'Edit', 'Undo')
  assert.ok(Math.abs(await value(stop(guide, 3)) - 27) <= 2)

  const crossing = interpolate(0.52)
  await page.mouse.click(crossing.x, crossing.y)
  await stop(guide, 4).waitFor()
  await drag(await point(stop(guide, 3)), interpolate(0.82), async () => {
    assert.ok(await value(stop(ramp, 3)) > 78)
    assert.equal(await value(stop(quickRamp, 3)), await value(stop(ramp, 3)))
  })
  assert.ok(await value(stop(guide, 3)) > 78)
  await chooseCommand(page, 'Edit', 'Undo')
  assert.ok(Math.abs(await value(stop(guide, 3)) - 27) <= 2)
  assert.ok(Math.abs(await value(stop(guide, 4)) - 52) <= 2)
  await chooseCommand(page, 'Edit', 'Undo')

  for (const choice of ['gradient', 'radial', 'angle', 'reflected', 'diamond']) {
    await appearance.getByLabel('Fill type').selectOption(choice)
    assert.equal(await guide.getByRole('slider', { name: /^Gradient stop / }).count(), 3)
    const handle = midpoint(guide, 1)
    const before = await value(handle)
    await handle.press('ArrowRight')
    assert.ok(await value(midpoint(ramp, 1)) > before, choice)
    const edit = stop(ramp, 3)
    await edit.press('ArrowRight')
    assert.equal(await value(stop(guide, 3)), await value(edit), choice)
  }

  const angle = appearance.getByRole('textbox', { name: 'Gradient angle' })
  assert.equal(await angle.getAttribute('type'), 'text')
  const numberBefore = Number(await angle.inputValue())
  const center = await point(angle)
  await drag({ x: center.x - 20, y: center.y }, { x: center.x - 10, y: center.y })
  assert.ok(Number(await angle.inputValue()) > numberBefore)
  await appearance.getByRole('button', { name: 'Calculate Gradient angle' }).click()
  await page.getByRole('textbox', { name: 'Calculation for Gradient angle' }).fill('15 * 2')
  await page.getByRole('button', { name: 'Apply result' }).click()
  const angleInput = await angle.elementHandle()
  try {
    await page.waitForFunction(element => element.value === '30', angleInput)
  } catch (error) {
    await page.screenshot({ path: join(output, 'qa-appearance-failure.png'), animations: 'disabled' })
    throw error
  }
  assert.ok(await guide.getByTestId('gradient-angle-handle').evaluate(element => {
    const rect = element.getBoundingClientRect()
    return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === element
  }), 'the angle handle remains reachable beside the quick appearance panel')
  await appearance.getByRole('button', { name: 'Edit expression for Opacity' }).click()
  await page.getByRole('textbox', { name: 'Formula for Opacity' }).fill('0.8')
  await page.getByRole('button', { name: 'Apply formula' }).click()
  const source = (await save()).layers.find(layer => layer.id === 'resize')
  assert.equal(source.opacity, 0.8)
  assert.equal(source.inputExpressions.fields.opacity.formula, '0.8')
  assert.equal(source.style.fill.gradient.type, 'diamond')
  assert.equal(source.style.fill.gradient.angle, 30)
  assert.equal(source.style.fill.gradient.stops.length, 3)
  assert.ok(source.style.fill.gradient.stops[0].midpoint > 0.5)
  await chooseCommand(page, 'Edit', 'Undo')
  console.log('Five gradient types, linked stop/midpoint handles, Undo and quick appearance fx verified.')
}

/** Verify the command bar without dispatching a command through application internals. */
async function exerciseCommandIcons(page) {
  const bar = page.getByRole('navigation', { name: 'Application menu' })
  const moved = ['Clone Tool…', 'Array Tool…', 'Array Along Path…', 'Array Grid…', 'Mirror Tool…']
  for (const name of ['File', 'Edit', 'Create', 'Tools', 'Window', 'Help']) {
    const button = bar.getByRole('button', { name, exact: true })
    const menu = page.getByRole('menu', { name: name + ' actions' })
    await button.press('ArrowDown')
    await menu.waitFor()
    const rows = menu.locator('[role=menuitem], [role=menuitemcheckbox]')
    assert.ok(await rows.count())
    assert.equal(await rows.locator('[data-menu-icon] svg[aria-hidden=true]').count(), await rows.count(), name)
    if (name === 'Edit' || name === 'Tools') {
      for (const label of moved) {
        assert.equal(await menu.getByRole('menuitem', { name: label, exact: true }).count(), name === 'Tools' ? 1 : 0, label)
      }
    }
    if (name === 'Tools') {
      assert.match(await menu.getByRole('menuitem', { name: 'Array Tool…', exact: true }).innerText(), /⇧⌘A/)
      assert.equal(await menu.getByRole('menuitem', { name: 'Array Grid…' }).locator('[data-menu-icon]').getAttribute('data-menu-icon'), 'grid')
    }
    if (name === 'Create') {
      await menu.getByRole('menuitem', { name: 'Path & Vector' }).click()
      const group = menu.getByRole('group', { name: 'Path & Vector' })
      assert.equal(await group.getByRole('menuitem', { name: 'Path', exact: true }).locator('[data-menu-icon]').getAttribute('data-menu-icon'), 'path')
      assert.equal(await group.getByRole('menuitem', { name: 'SVG Import', exact: true }).count(), 1)
    }
    await page.keyboard.press('Escape')
    assert.ok(await button.evaluate(node => node === document.activeElement))
  }
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  for (const reset of [false, true]) {
    await chooseCommand(page, 'Window', 'Settings…')
    await settings.getByRole('tab', { name: 'Menu icons' }).click()
    await settings.getByRole('searchbox', { name: 'Filter commands' }).fill('Clone Tool')
    if (reset) await settings.getByRole('button', { name: 'Use default', exact: true }).click()
    else await settings.getByRole('radio', { name: 'Star', exact: true }).check()
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    await bar.getByRole('button', { name: 'Tools', exact: true }).click()
    const clone = page.getByRole('menuitem', { name: 'Clone Tool…', exact: true })
    assert.equal(await clone.locator('[data-menu-icon]').getAttribute('data-menu-icon'), reset ? 'clone' : 'star')
    await page.keyboard.press('Escape')
  }
}

/** Select actual ink in the displayed artboard. The red glyphs are unique in
 * this test and their bounds are independent of the editor selection overlay. */
async function outlineInk(artboard) {
  return artboard.evaluate(canvas => {
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    const ctx = copy.getContext('2d')
    ctx.drawImage(canvas, 0, 0)
    const pixels = ctx.getImageData(0, 0, copy.width, copy.height).data
    let left = copy.width, top = copy.height, right = 0, bottom = 0
    const ink = []
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 150 || pixels[i + 1] > 80 || pixels[i + 2] > 90 || pixels[i + 3] < 190) continue
      const x = (i / 4) % copy.width, y = Math.floor(i / 4 / copy.width)
      left = Math.min(x, left)
      right = Math.max(x, right)
      top = Math.min(y, top)
      bottom = Math.max(y, bottom)
      ink.push({ x, y })
    }
    if (ink.length < 100) throw new Error('Missing text or spline pixels.')
    return { left, top, right, bottom, sample: ink[Math.floor(ink.length / 3)] }
  })
}

/** Exercise font consent and conversion in a fresh Electron profile. The
 * bundled face may change glyphs, while its measured ink stays in place. */
async function exerciseTextOutline(page, viewport, select, save) {
  const artboard = viewport.locator('canvas[width="600"][height="400"]').first()
  const before = await save()
  const text = before.layers.find(layer => layer.id === 'label')
  assert.equal(text.type, 'text')
  const bounds = await outlineInk(artboard)
  await select(text.name)
  await artboard.screenshot({ path: join(output, 'qa-text-before.png') })
  for (const accept of [false, true]) {
    const box = await artboard.boundingBox()
    assert.ok(box)
    await page.mouse.click(box.x + box.width * bounds.sample.x / width,
      box.y + box.height * bounds.sample.y / height, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Convert', exact: true }).hover()
    const [question] = await Promise.all([
      page.waitForEvent('dialog').then(async dialog => {
        const message = dialog.message()
        if (accept) await dialog.accept()
        else await dialog.dismiss()
        return message
      }),
      page.getByRole('menuitem', { name: 'Convert Spline', exact: true }).click(),
    ])
    assert.match(question, /Geist/)
    if (!accept) assert.deepEqual((await save()).layers, before.layers)
  }
  await page.getByRole('heading', { name: 'Spline Appearance', exact: true }).waitFor()
  const after = await save()
  const result = after.layers.find(layer => layer.id === text.id)
  assert.deepEqual(after.layers.map(layer => layer.id), before.layers.map(layer => layer.id))
  assert.equal(result.type, 'spline')
  assert.equal(result.name, text.name)
  assert.deepEqual(result.transform, text.transform)
  assert.equal(result.style.fill.color, text.text.color)
  assert.ok(!result.text && !result.size)
  assert.ok(Object.keys(result.spline.points).length > 10)
  assert.ok(Object.keys(result.spline.contours).length >= 5, 'B and O outlines must retain holes')
  await artboard.screenshot({ path: join(output, 'qa-text-after.png') })
  const converted = await outlineInk(artboard)
  for (const edge of ['left', 'top', 'right', 'bottom']) {
    assert.ok(Math.abs(converted[edge] - bounds[edge]) <= 2, edge + ' ink shifted by more than two pixels')
  }
  await chooseCommand(page, 'Edit', 'Undo')
  assert.deepEqual((await save()).layers, before.layers)
  await chooseCommand(page, 'Edit', 'Redo')
  assert.deepEqual((await save()).layers, after.layers)
  console.log('In-place text conversion, font consent, ink bounds, glyph holes, Undo and Redo verified.')
}

/** Drive an independent copy, then actual normal-aligned path instances. */
async function editTools(application, page, profile, select) {
  const save = () => saveProject(application, page, join(profile, 'edit-tools.json'))
  await select('Manual card')
  await chooseCommand(page, 'Tools', 'Clone Tool…')
  const clone = page.getByRole('dialog', { name: 'Clone selection' })
  await page.locator('body > [data-workbench-window="clone"]').waitFor()
  await clone.getByRole('button', { name: 'Independent Copy' }).waitFor()
  const offsetX = clone.getByRole('textbox', { name: 'Offset X (px)', exact: true })
  assert.equal(await offsetX.getAttribute('type'), 'text')
  await offsetX.fill('73')
  await offsetX.press('Enter')
  assert.equal(await offsetX.inputValue(), '73')
  await offsetX.click({ button: 'right' })
  const offsetSlider = page.getByRole('slider', { name: 'Offset X (px) slider', exact: true })
  await offsetSlider.waitFor()
  assert.equal(await offsetSlider.inputValue(), '73')
  await offsetSlider.press('ArrowRight')
  assert.equal(await offsetX.inputValue(), '74')
  await offsetSlider.press('Escape')
  await offsetSlider.waitFor({ state: 'hidden' })
  await clone.getByRole('button', { name: 'Calculate Offset Y (px)' }).waitFor()
  await clone.getByRole('button', { name: 'Linked Instance' }).waitFor()
  const link = clone.getByRole('button', { name: 'Linked Instance' })
  await link.click()
  assert.equal(await link.getAttribute('aria-pressed'), 'true')
  await page.screenshot({ path: join(output, 'qa-clone.png') })
  await clone.getByRole('button', { name: 'Clone', exact: true }).click()
  assert.ok((await save()).layers.some(layer => layer.instanceOf === 'hero'))
  await chooseCommand(page, 'Edit', 'Undo')
  await select('Manual card')
  await chooseCommand(page, 'Tools', 'Array Tool…')
  const array = page.getByRole('dialog', { name: 'Array selection' })
  await page.locator('body > [data-workbench-window="array"]').waitFor()
  await array.getByRole('button', { name: 'Array Grid' }).click()
  assert.equal(await array.getByRole('button', { name: 'Array Grid' }).getAttribute('aria-pressed'), 'true')
  const set = async (name, value) => {
    const control = array.getByRole('textbox', { name })
    await control.fill(String(value))
    await control.press('Enter')
  }
  await set('Array X columns', 4)
  await set('Array Y rows', 3)
  await array.getByText(/11 new occurrences/).waitFor()
  await array.getByRole('button', { name: 'Apply array' }).click()
  assert.equal((await save()).layers.length - source.layers.length, 11)
  await chooseCommand(page, 'Edit', 'Undo')
  await select('Manual card')
  await chooseCommand(page, 'Tools', 'Array Along Path…')
  await page.locator('body > [data-workbench-window="array"]').waitFor()
  assert.equal(await array.getByRole('button', { name: 'Array Path' }).getAttribute('aria-pressed'), 'true')
  await array.getByRole('combobox', { name: 'Array Target path' }).selectOption('line')
  await array.getByRole('combobox', { name: 'Array path orientation' }).selectOption('normal')
  await array.getByRole('combobox', { name: 'Array Mode' }).selectOption('instance')
  await page.screenshot({ path: join(output, 'qa-array-path.png') })
  await array.getByRole('button', { name: 'Apply array' }).click()
  const instances = (await save()).layers.filter(layer => !source.layers.some(original => original.id === layer.id))
  const roots = instances.filter(layer => layer.type === 'group')
  assert.ok(roots.length > 0)
  assert.equal(instances.length, roots.length * 2)
  for (const root of roots) {
    assert.ok(Math.abs(root.transform.rotationDeg - 90) < 0.01)
    assert.ok(instances.some(layer => layer.parentId === root.id && layer.instanceOf === 'hero'))
  }
  await chooseCommand(page, 'Edit', 'Undo')
  await select('Record card')
  await chooseCommand(page, 'Edit', 'Copy')
  await chooseCommand(page, 'Edit', 'Paste')
  assert.equal((await save()).layers.length, source.layers.length + 1)
  await chooseCommand(page, 'Edit', 'Cut')
  assert.equal((await save()).layers.length, source.layers.length)
  await chooseCommand(page, 'Edit', 'Paste')
  await chooseCommand(page, 'Edit', 'Delete')
  assert.equal((await save()).layers.length, source.layers.length)
  await select('Record card')
  await chooseCommand(page, 'Edit', 'Duplicate')
  assert.equal((await save()).layers.length, source.layers.length + 1)
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Redo')
  assert.equal((await save()).layers.length, source.layers.length + 1)
  await chooseCommand(page, 'Edit', 'Undo')
  console.log('Edit clipboard and history, Clone choices and Grid/Path arrays verified.')
}

const profile = await mkdtemp(join(tmpdir(), 'chorono-quality-'))
await mkdir(join(profile, 'downloads'))
let application
let page
try {
  application = await electron.launch({ executablePath, timeout: 30_000, args: smokeProfileArgs(profile),
    env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: await smokePort() } })
  assert.equal(await application.evaluate(({ app }) => app.isPackaged), true)
  assert.equal(await realpath(await application.evaluate(({ app }) => app.getPath('userData'))), await realpath(profile))
  page = await application.firstWindow({ timeout: 30000 })
  page.setDefaultTimeout(8000)
  await page.getByRole('button', { name: 'Open editor', exact: true }).click()
  assert.match(await application.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items
    .find(item => item.label === 'Settings…').accelerator), /Command.*,/)

  const viewport = page.getByTestId('canvas-viewport')
  const timeline = page.locator('[data-layer-timeline]')
  const hierarchy = page.getByRole('tree', { name: 'Timeline layer hierarchy' })
  const select = name => hierarchy.getByRole('treeitem', { name, exact: true }).click()
  const save = () => saveProject(application, page, join(profile, 'downloads', 'source.json'))
  const file = page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name: 'File', exact: true })
  await file.click()
  assert.equal(await page.getByRole('menu', { name: 'File actions' }).getByText('3D Model or Scene…', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  const create = page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name: 'Create', exact: true })
  await create.click()
  const threeDCreateCount = await page.getByRole('menu', { name: 'Create actions' }).getByText('3D Viewport', { exact: true }).count()
  await page.keyboard.press('Escape')
  const fixture = join(profile, 'quality.chorono.json')
  const menuOutline = process.argv.includes('--menu-outline')
  const outline = { id: 'label', name: 'Outline sample', type: 'text', opacity: 1,
    transform: { ...at(205, 130), anchorX: 70, anchorY: 55 }, size: { width: 145, height: 115 },
    text: { value: 'BO', color: '#C31827', fontFamily: 'Arial', fontSize: 96 } }
  const testScene = menuOutline ? { ...source,
    layers: [rect('hero', 'Manual card', 20, 300), outline, source.layers.at(-1)],
    timelines: [{ ...source.timelines[0], layerIds: ['hero', 'label', 'line'] }] } : source
  await writeFile(fixture, JSON.stringify(testScene))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(fixture)
  await hierarchy.getByRole('treeitem', { name: 'Manual card', exact: true }).waitFor()
  if (menuOutline) {
    await exerciseCommandIcons(page)
    await exerciseTextOutline(page, viewport, select, save)
  } else if (process.argv.includes('--appearance')) {
    await exerciseAppearanceWindow(application, page, viewport, select)
    await exerciseResizeAndAppearance(page, viewport, select, save)
    console.log('Quick appearance, gradients, panel placement and Mesh2D conversion verified.')
  } else {
  await settingsAndDock(application, page, viewport, profile)
  await exerciseToolDock(page)
  await exerciseAppearanceWindow(application, page, viewport, select)
  await exerciseResizeAndAppearance(page, viewport, select, save)
  const mode = (name) => timeline.getByRole('button', { name: new RegExp(name + '$') })
  const transport = name => timeline.getByRole('button', { name, exact: true })
  const setKey = timeline.getByRole('group', { name: 'Set Key' }).getByRole('button').first()
  await select('Manual card')
  await mode('Manual').click()
  assert.equal(await mode('Manual').getAttribute('aria-pressed'), 'true')
  await setKey.click()
  assert.deepEqual(xKeys(await save(), 'hero').map(key => [key.timeMs, key.value]), [[0, 100]])
  await transport('Timeline end (End)').click()
  await moveCard(page, viewport, 150, 125, 80, 40)
  const translated = xKeys(await save(), 'hero')
  assert.deepEqual(translated.map(key => key.timeMs), [0], 'Manual transport should not add a key')
  assert.ok(Math.abs(translated[0].value - 180) < 3, JSON.stringify(translated))
  await setKey.click()
  const manual = xKeys(await save(), 'hero')
  assert.equal(manual.length, 2)
  assert.deepEqual(manual.map(key => key.timeMs), [0, durationMs])
  assert.equal(manual[0].value, translated[0].value)
  assert.ok(Math.abs(manual[1].value - 180) < 3, JSON.stringify(manual))
  const end = viewport.getByRole('button', { name: 'Motion key 2000.00 milliseconds' })
  const dot = await end.boundingBox()
  assert.ok(dot, 'missing editable position key')
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2)
  await page.mouse.down()
  // Move far enough to clear the later 0.5 px/frame motion-blur threshold.
  await page.mouse.move(dot.x + dot.width / 2 + 72, dot.y + dot.height / 2 + 36, { steps: 5 })
  await page.mouse.up()
  const moved = xKeys(await save(), 'hero')
  assert.deepEqual(moved.map(key => key.timeMs), [0, durationMs])
  assert.equal(moved[0].value, manual[0].value)
  assert.ok(moved[1].value > manual[1].value + 5)
  await chooseCommand(page, 'Edit', 'Undo')
  assert.deepEqual(xKeys(await save(), 'hero'), manual)
  // Keep the explicitly moved end key for the later motion-blur pixel check.
  // Manual translation shifted the original path, so the two earlier keys overlap.
  await chooseCommand(page, 'Edit', 'Redo')
  assert.deepEqual(xKeys(await save(), 'hero'), moved)
  await page.screenshot({ path: join(output, 'qa-motion-path.png') })

  await select('Auto card')
  await transport('Timeline start (Home)').click()
  await mode('Auto').click()
  assert.equal(await mode('Auto').getAttribute('aria-pressed'), 'true')
  await transport('Next frame (Right)').click()
  await transport('Next frame (Right)').click()
  assert.equal(xKeys(await save(), 'auto').length, 0)
  await moveCard(page, viewport, 420, 125, 45, 28)
  const auto = xKeys(await save(), 'auto')
  assert.equal(auto.length, 2)
  assert.deepEqual([auto[0].timeMs, auto[0].value], [0, 370])
  assert.ok(Math.abs(auto[1].timeMs - 200 / 3) < 0.01 && auto[1].value > 400, JSON.stringify(auto))
  await select('Record card')
  await transport('Timeline start (Home)').click()
  await mode('REC').click()
  assert.equal(await mode('REC').getAttribute('aria-pressed'), 'true')
  const recordingBorder = viewport.getByRole('status', { name: 'Recording armed' })
  await recordingBorder.waitFor()
  await moveCard(page, viewport, 150, 270, 15, 0)
  assert.equal(xKeys(await save(), 'rec').length, 0)
  const play = timeline.getByTitle(/Play \/ Pause/).first()
  await play.click()
  await moveCard(page, viewport, 165, 270, 45, 18)
  if ((await play.innerText()).includes('Pause')) await play.click()
  assert.ok(xKeys(await save(), 'rec').some(key => key.timeMs > 0 && key.value > 140), 'REC produced no playback key')
  await mode('Manual').click()
  await recordingBorder.waitFor({ state: 'hidden' })
  console.log('Set Key keeps both poses, viewport points drag at fixed times with one Undo, Auto and REC recorded correct frames.')

  await select('Manual card')
  await chooseCommand(page, 'Window', 'Show Effects')
  const blur = page.getByRole('button', { name: 'Add Blur', exact: true })
  await blur.waitFor()
  const icon = await blur.evaluate(async button => {
    const image = new Image()
    image.src = getComputedStyle(button.firstElementChild).backgroundImage.slice(5, -2)
    await image.decode()
    const rect = button.getBoundingClientRect()
    return { width: image.naturalWidth, height: image.naturalHeight, aspectError: Math.abs(rect.width - rect.height) }
  })
  assert.deepEqual(icon, { width: 640, height: 320, aspectError: 0 })
  await blur.click()
  assert.equal((await save()).layers.find(layer => layer.id === 'hero').effectsChain[0].type, 'blur')
  const effectStack = page.getByRole('region', { name: 'Layer effects stack' })
  const blurRow = effectStack.getByRole('button', { name: 'Effect · Blur', exact: true })
  assert.equal(await blurRow.getAttribute('aria-expanded'), 'true')
  await effectStack.getByRole('textbox', { name: 'Radius (px)', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('chorono.desktop.quick-appearance')), 'off')
  await effectStack.getByRole('checkbox', { name: 'Enable Blur', exact: true }).uncheck()
  assert.equal((await save()).layers.find(layer => layer.id === 'hero').effectsChain[0].enabled, false)
  await chooseCommand(page, 'Edit', 'Undo')
  for (const toast of await page.getByRole('alert').filter({ hasText: 'Exported' }).getByTitle('Dismiss').all()) {
    await toast.click({ timeout: 750 }).catch(() => undefined)
  }
  await page.screenshot({ path: join(output, 'qa-effects.png') })
  await chooseCommand(page, 'Edit', 'Undo')
  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  await page.getByTitle('Motion', { exact: true }).click()
  await transport('Timeline start (Home)').click()
  for (let frame = 0; frame < 15; frame++) await transport('Next frame (Right)').click()
  await timeline.getByText('500 / 2000 ms', { exact: true }).waitFor()
  const artboard = viewport.locator('canvas[width="600"][height="400"]').first()
  const sharp = await artboard.evaluate(canvas => canvas.toDataURL())
  await page.getByRole('checkbox', { name: 'Enabled', exact: true }).last().check()
  await page.waitForFunction(({ sharp }) => {
    const canvas = document.querySelector('[data-testid="canvas-viewport"] canvas[width="600"][height="400"]')
    return !!canvas && canvas.toDataURL() !== sharp
  }, { sharp })
  const bake = page.getByRole('button', { name: 'Bake Motion Blur', exact: true })
  assert.equal(await bake.isEnabled(), true, await bake.getAttribute('title'))
  await bake.click()
  const baked = await save()
  assert.equal(baked.layers.find(layer => layer.id === 'hero').motionBlur.baked, true)
  assert.ok(baked.layers.length > source.layers.length)
  await page.getByRole('button', { name: 'Clear Motion Blur Bake', exact: true }).click()
  const clean = await save()
  assert.equal(clean.layers.length, source.layers.length)
  assert.equal(clean.layers.find(layer => layer.id === 'hero').motionBlur.baked, false)
  console.log('Bundled effect icon and native Motion Blur Bake/Clear verified.')

  await editTools(application, page, profile, select)
  assert.equal(threeDCreateCount, 1)
  const model = join(profile, 'quality-arm.glb')
  await writeFile(model, armLoopGlb())
  const [mediaPicker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'From File…')])
  await mediaPicker.setFiles(model)
  await page.getByText('Open 3D Modeling to import this model.', { exact: true }).waitFor()
  assert.equal((await save()).layers.length, source.layers.length)
  await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await application.evaluate(({ dialog }, path) => {
    const open = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = open
      return { canceled: false, filePaths: [path] }
    }
  }, model)
  await chooseCommand(page, 'File', '3D Model or Scene…')
  await page.getByRole('region', { name: '3D viewport 1', exact: true }).waitFor({ timeout: 20_000 })
  console.log('GLB rejected as a 2D asset and imported through the native 3D Modeling command.')
  }
} catch (error) {
  await page?.screenshot({ path: join(output, 'qa-failure.png') }).catch(() => undefined)
  throw error
} finally {
  await application?.evaluate(({ app }) => setImmediate(() => app.exit(0))).catch(() => undefined)
  if (application && application.process().exitCode === null) await application.close().catch(() => undefined)
  await rm(profile, { recursive: true, force: true })
}
