import assert from 'node:assert/strict'
import { join } from 'node:path'
import { openHudEditor, openHudFile } from './hud-smoke.mjs'

const screenName = 'Vitality display'
const compositionName = 'Health card artwork'
const parameterId = 'linked-opacity'
const text = { name: 'Readout', x: 36, y: 24, width: 300, height: 96, anchor: 'left-top', designX: 132, designY: 78 }
const shape = { name: 'Vitality fill', x: 48, y: 150, width: 300, height: 64, anchor: 'right-top', designX: 1476, designY: 204 }
const art = { x: 36, y: 260, width: 360, height: 104, anchor: 'left-top', designX: 132, designY: 314 }
const display = { width: 1920, height: 1080, scaling: 'fit' }
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const checkbox = (scope, name) => scope.getByRole('checkbox', { name, exact: true })
const library = page => page.getByRole('region', { name: 'Content Library', exact: true })
const modes = page => page.getByRole('navigation', { name: 'Editor mode', exact: true })
const workbench = page => page.getByRole('dialog', { name: 'UI Screen', exact: true })
const layer = (dialog, id) => dialog.locator(`[data-game-ui-screen-element="${id}"]`)
const settingsDialog = page => page.getByRole('dialog', { name: 'Game Settings', exact: true })

/** Set layout through the author-facing fields and keep the default 5% safe area. */
async function placeLayer(dialog, values, editField) {
  if (values.name) await editField(dialog, 'Layer name', values.name)
  await combo(dialog, 'Anchor').selectOption(values.anchor)
  await checkbox(dialog, 'Use safe area').check()
  for (const [name, value] of [['X offset', values.x], ['Y offset', values.y], ['Width', values.width], ['Height', values.height]]) {
    await editField(dialog, name, value)
  }
}

/** Open the active Game's HUD panel using the same menu and keyboard path as the editor. */
async function showHudSettings(page, chooseCommand, enter) {
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = settingsDialog(page)
  await enter(button(settings, 'Gameplay'))
  return settings
}

/** Create and bind an empty Screen asset through the normal library controls.
 * The fixture supplies the world, health trigger and editable 2D composition. */
export async function authorUiScreenHud({ application, page, fixture, directory, chooseCommand, enter, tabTo, compact,
  capture, verifyFocus, editField, dismissToasts, saveProject }) {
  const { ids, window } = await openHudEditor({ application, page, fixture, chooseCommand, enter, dismissToasts }, true)
  const restoreWide = async () => {
    await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1440, 900) })
    await page.waitForFunction(() => innerWidth >= 1400)
  }
  await enter(button(library(page).getByRole('navigation', { name: 'Content Library sources', exact: true }), 'UI'))
  await enter(button(library(page).getByRole('group', { name: 'Content Library actions', exact: true }), 'Add'))
  await enter(page.getByRole('menuitem', { name: 'UI Screen', exact: true }))
  const create = page.getByRole('dialog', { name: 'New UI Screen', exact: true })
  await field(create, 'Screen name').fill(screenName)
  await combo(create, 'Screen role').selectOption('hud')
  await enter(button(create, 'Create Screen'))
  const dialog = workbench(page)
  await dialog.waitFor()
  assert.equal(await dialog.locator('[data-game-ui-screen-element]').count(), 0)

  await enter(button(dialog, 'Add Text'))
  await placeLayer(dialog, text, editField)
  const fallback = field(dialog, 'Text content')
  await fallback.fill('Offline')
  await fallback.press('Tab')
  await editField(dialog, 'Font size', 78)
  const textSource = combo(dialog, 'Text content source')
  await textSource.selectOption('player.health')
  await enter(button(dialog, 'Undo'))
  assert.notEqual(await textSource.inputValue(), 'player.health')
  await enter(button(dialog, 'Redo'))
  assert.equal(await textSource.inputValue(), 'player.health')

  await enter(button(dialog, 'Add Shape'))
  await placeLayer(dialog, shape, editField)
  await combo(dialog, 'Shape type').selectOption('rectangle')
  await editField(dialog, 'Color', '#55c6af')
  await combo(dialog, 'Shape fill source').selectOption('player.health.ratio')

  await enter(button(dialog, 'Add 2D Source'))
  await combo(dialog, '2D composition').selectOption({ label: compositionName })
  await enter(button(dialog, 'Add Layer'))
  await placeLayer(dialog, art, editField)
  const parameter = combo(dialog, 'Target parameter')
  await compact(application, page)
  await tabTo(page, parameter)
  await verifyFocus(page, parameter)
  await parameter.selectOption(parameterId)
  await verifyFocus(page, parameter)
  await capture(application, page, directory, '00-data-binding-200.png')
  await restoreWide()
  const layers = dialog.locator('[data-game-ui-screen-element]')
  const [textId, shapeId, artId] = await layers.evaluateAll(nodes => nodes.map(node => node.dataset.gameUiScreenElement))
  assert.ok(textId && shapeId && artId)
  assert.equal(new Set([textId, shapeId, artId]).size, 3)

  const beforePreview = join(fixture, 'before-preview.chorono.json')
  await enter(button(dialog, 'Close'))
  const beforeDataTest = (await saveProject(application, page, beforePreview)).editorSession.gameWorkspace
  const [screen] = beforeDataTest.present.uiScreens
  assert.equal(screen.name, screenName)
  assert.equal(screen.role, 'hud')
  assert.deepEqual(screen.display, display)
  assert.deepEqual(screen.safeArea, { top: .05, right: .05, bottom: .05, left: .05 })
  assert.deepEqual(screen.elements.map(element => [element.id, element.textBinding ?? element.fillBinding
    ?? [element.compositionId, element.parameterBinding]]), [
    [textId, 'player.health'], [shapeId, 'player.health.ratio'],
    [artId, [ids.composition, { source: 'player.health.ratio', parameterId }]],
  ])
  assert.equal(screen.elements[0].text, 'Offline')

  const openScreen = () => enter(library(page).locator(`[data-library-item="ui-screen/${screen.id}"]`))
  await openScreen()
  await enter(button(dialog, compositionName))
  await layer(dialog, textId).getByText('Offline', { exact: true }).waitFor()
  await checkbox(dialog, 'Test data').check()
  await layer(dialog, textId).getByText('85', { exact: true }).waitFor()
  await layer(dialog, shapeId).locator('[data-game-ui-screen-fill="0.85"]').waitFor({ state: 'attached' })
  await enter(button(dialog, 'Play 2D sources'))
  await capture(application, page, directory, '01-parameter-binding.png')
  await enter(button(dialog, 'Pause 2D sources'))
  await editField(dialog, 'Preview health', 100)
  await layer(dialog, textId).getByText('100', { exact: true }).waitFor()
  await layer(dialog, shapeId).locator('[data-game-ui-screen-fill="1"]').waitFor({ state: 'attached' })
  await capture(application, page, directory, '02-test-data.png')
  await enter(button(dialog, 'Open 2D Source'))
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(node => node.getAttribute('aria-pressed') === 'true',
    await button(modes(page), '2D Graphics').elementHandle())
  await capture(application, page, directory, '03-editable-2d-source.png')
  await enter(button(modes(page), 'Game'))
  const afterDataTest = await saveProject(application, page, join(fixture, 'after-preview.chorono.json'))
  assert.deepEqual(afterDataTest.editorSession.gameWorkspace, beforeDataTest)

  const settings = await showHudSettings(page, chooseCommand, enter)
  await compact(application, page)
  const picker = combo(settings, 'HUD screen')
  await tabTo(page, picker)
  await verifyFocus(page, picker)
  assert.deepEqual(await picker.selectOption({ label: screenName }), [screen.id])
  await capture(application, page, directory, '04-game-hud-selection-200.png')
  const apply = button(settings, 'Apply')
  await tabTo(page, apply)
  await page.keyboard.press('Enter')
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
  await restoreWide()

  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(button(explorer, 'Undo'))
  const undone = await saveProject(application, page, join(fixture, 'assignment-undone.chorono.json'))
  assert.deepEqual(undone.editorSession.gameWorkspace.present, beforeDataTest.present)
  await enter(button(explorer, 'Redo'))
  const savedPath = join(fixture, 'bound-hud.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const workspace = saved.editorSession.gameWorkspace
  assert.equal(workspace.past.length, beforeDataTest.past.length + 1)
  assert.equal(workspace.present.games[0].settings.hudScreenId, screen.id)
  assert.deepEqual(workspace.present.uiScreens, [screen])
  await openHudFile(page, savedPath, { chooseCommand, enter })
  await dismissToasts(page)
  await showHudSettings(page, chooseCommand, enter)
  assert.equal(await combo(settings, 'HUD screen').inputValue(), screen.id)
  await enter(button(settings, 'Open UI Screen'))
  await dialog.waitFor()
  assert.equal(await checkbox(dialog, 'Test data').isChecked(), false)
  await enter(button(dialog, compositionName))
  assert.equal(await combo(dialog, 'Target parameter').inputValue(), parameterId)
  await capture(application, page, directory, '05-reopened-binding.png')
  await enter(button(dialog, 'Close'))
  await dialog.waitFor({ state: 'hidden' })
  return { ids: { ...ids, text: textId, shape: shapeId, art: artId, screen: screen.id }, screen, workspace }
}

/** Measure independent source-unit locations in the actual HUD and world
 * canvases. React and exported playback both provide a Fit-scaled HUD canvas. */
function sampleScreenPicture({ node, display, text, shape, art, world, health, animationAfter }) {
  const context = node.getContext('2d')
  const scale = Math.min(node.width / display.width, node.height / display.height)
  const origin = [(node.width - display.width * scale) / 2, (node.height - display.height * scale) / 2]
  if (!scale) return null
  const x = designX => Math.round(origin[0] + designX * scale)
  const y = designY => Math.round(origin[1] + designY * scale)
  const pixel = (designX, designY) => [...context.getImageData(x(designX), y(designY), 1, 1).data]
  const rowMatches = (left, right, designY, rgb) => {
    const start = x(left), width = x(right) - start
    const { data } = context.getImageData(start, y(designY), width, 1)
    const matches = []
    for (let index = 0; index < width; index++) {
      const offset = index * 4
      if (data[offset + 3] === 255 && rgb.every((value, channel) => data[offset + channel] === value)) {
        matches.push((start + index - origin[0]) / scale)
      }
    }
    return matches
  }
  const fill = rowMatches(shape.designX - 12, shape.designX + shape.width + 12, shape.designY + shape.height / 2, [85, 198, 175])
  // At the narrowest editor preview the 22×16 stripe is only two backing
  // pixels across. Detect its blue contribution across the painted band.
  const stripeLeft = x(art.designX + 48)
  const stripeTop = y(art.designY + 18)
  const stripeWidth = x(art.designX + 312) - stripeLeft
  const stripeHeight = y(art.designY + 38) - stripeTop
  const { data: stripe } = context.getImageData(stripeLeft, stripeTop, stripeWidth, stripeHeight)
  let stripeX = 0, stripePixels = 0
  for (let index = 0; index < stripe.length; index += 4) {
    const red = stripe[index], blue = stripe[index + 2]
    if (stripe[index + 3] !== 255 || blue < 172 || blue - red < 36) continue
    stripeX += (index / 4) % stripeWidth
    stripePixels++
  }
  const blendedArt = pixel(art.designX + 330, art.designY + 75)
  const landmark = world && rowMatches(2, display.width - 2, display.height * (200 - 90) / 360, [248, 180, 82]).length > 0
  const width = x(text.designX + text.width) - x(text.designX)
  const height = y(text.designY + text.height) - y(text.designY)
  const { data: letters } = context.getImageData(x(text.designX), y(text.designY), width, height)
  let textStart = width, textEnd = -1
  for (let index = 0; index < letters.length; index += 4) {
    // Transparent editor ink preserves authored RGB with partial coverage.
    // Standalone text is already composited over the dark game frame.
    if (letters[index + 3] < 48 || Math.min(letters[index], letters[index + 1], letters[index + 2]) < (world ? 140 : 200)) continue
    const column = (index / 4) % width
    textStart = Math.min(textStart, column)
    textEnd = Math.max(textEnd, column)
  }
  const animationX = stripePixels ? (stripeLeft + stripeX / stripePixels + .5 - origin[0]) / scale : undefined
  const result = {
    health: Number(node.dataset.gameUiHealth),
    fillStart: fill[0], fillWidth: fill.length / scale, art: blendedArt,
    textWidth: Math.max(0, textEnd - textStart + 1) / scale, animationX, landmark: Boolean(landmark), scale,
  }
  if (animationAfter !== undefined) return animationX !== undefined && Math.abs(animationX - animationAfter) >= 12 && result
  if (health === undefined) return result
  const expectedArt = health === 85 ? [181, 71, 143] : [209, 77, 158]
  return result.health === health && (world ? landmark === (health === 100) : true)
    && Math.abs(result.fillStart - shape.designX) <= 2 / scale
    && Math.abs(result.fillWidth - shape.width * health / 100) <= 2 / scale
    && expectedArt.every((value, channel) => Math.abs(result.art[channel] - value) <= 2) && result.art[3] === 255
    && result.textWidth > 0 && animationX !== undefined && result
}

/** Keep a failed painted pixel check actionable even if the DOM state is
 * already correct. Report observed colors/geometry and source-unit tolerance. */
async function readHealthFrame(page, input, health) {
  try {
    const matchedFrame = await page.waitForFunction(sampleScreenPicture, { ...input, health }, { timeout: 8000 })
    try { return await matchedFrame.jsonValue() }
    finally { await matchedFrame.dispose() }
  }
  catch (cause) {
    const observed = await page.evaluate(sampleScreenPicture, input)
    throw new Error(`The authored HUD did not paint health ${health}. ${JSON.stringify(observed)}`, { cause })
  }
}

/** A load at health 85 must animate the linked timeline without a gameplay input. */
async function readAnimatedFrame(page, input, before) {
  const matchedFrame = await page.waitForFunction(sampleScreenPicture, { ...input, animationAfter: before.animationX }, { timeout: 4000 })
  const sample = await matchedFrame.jsonValue().finally(() => matchedFrame.dispose())
  assert.equal(sample.health, 85)
  assert.deepEqual(sample.art, before.art)
  const quantization = 1 / sample.scale
  assert.ok(sample.animationX >= art.designX + 77 - quantization && sample.animationX <= art.designX + 285 + quantization)
  return sample.animationX
}

/** Use one actual health sensor and the editor's following camera. */
export async function verifyEditorUiScreenHud({ page, ids, enter, capture }) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const surface = viewport.locator(`canvas[data-game-ui-screen="${ids.screen}"]`)
  const readout = viewport.locator(`[data-game-ui-screen-text="${ids.text}"]`)
  const camera = viewport.getByLabel('Runtime Camera2D', { exact: true })
  const actor = viewport.locator(`[data-game-actor="${ids.player}"]`)
  assert.equal(await surface.count(), 0)
  const play = button(viewport, 'Play')
  await page.waitForFunction(control => !control.disabled, await play.elementHandle())
  await enter(play)
  await surface.waitFor()
  assert.equal(await surface.evaluate(node => getComputedStyle(node).pointerEvents), 'none')
  await readout.filter({ hasText: /^85$/ }).waitFor({ state: 'attached' })
  const input = { node: await surface.elementHandle(), display, text, shape, art, world: false }
  const before = await readHealthFrame(page, input, 85)
  const initialCamera = Number(await camera.getAttribute('data-game-camera-x'))
  assert.equal(initialCamera, 640)
  const animatedX = await readAnimatedFrame(page, input, before)
  await capture('06-editor-health-85.png')
  let after
  await page.keyboard.down('ArrowRight')
  try {
    await readout.filter({ hasText: /^100$/ }).waitFor({ state: 'attached' })
    await page.waitForFunction(node => Number.parseFloat(node.style.left) >= 1060, await actor.elementHandle())
    after = await readHealthFrame(page, input, 100)
  } finally { await page.keyboard.up('ArrowRight') }
  await enter(button(viewport, 'Pause'))
  const healedCamera = Number(await camera.getAttribute('data-game-camera-x'))
  assert.ok(healedCamera >= 980)
  assert.ok(after.textWidth > before.textWidth + 15)
  assert.ok(Math.abs(after.fillStart - before.fillStart) <= 2 / after.scale)
  await capture('07-editor-health-100.png')
  await enter(button(viewport, 'Stop'))
  await surface.waitFor({ state: 'hidden' })
  return { before, after, animatedX, camera: [initialCamera, healedCamera] }
}

/** Verify health, anchored fill, linked parameter and timeline through a real
 * standalone canvas. The amber landmark enters from the moving world camera. */
export async function verifyStandaloneUiScreenHud(page, ids, directory, host) {
  await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await button(page, 'Start').click()
  const meter = page.getByRole('meter', { name: `${screenName} health`, exact: true })
  const surface = page.locator(`canvas#viewport[data-game-ui-screen="${ids.screen}"]`)
  await surface.waitFor()
  const input = { node: await surface.elementHandle(), display, text, shape, art, world: true }
  const before = await readHealthFrame(page, input, 85)
  assert.equal(await meter.evaluate(node => node.value), 85)
  const animatedX = await readAnimatedFrame(page, input, before)
  await page.screenshot({ path: join(directory, `${host}-health-85.png`) })
  let after
  await page.keyboard.down('ArrowRight')
  try { after = await readHealthFrame(page, input, 100) }
  finally { await page.keyboard.up('ArrowRight') }
  assert.equal(await meter.evaluate(node => node.value), 100)
  assert.ok(after.textWidth > before.textWidth + 15)
  assert.ok(Math.abs(after.fillStart - before.fillStart) <= 2 / after.scale)
  await page.screenshot({ path: join(directory, `${host}-health-100.png`) })
  return { before, after, animatedX }
}
