import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const hudRegion = scope => scope.getByRole('region', { name: 'Game HUD', exact: true })
const wide = [108, 128, 360, 104]
const tall = [66, 212, 360, 104]

/** Open an engineering fixture through the native portable scene picker. */
export async function openHudFile(page, path, { chooseCommand, enter }) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await chooser.setFiles(path)
  await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
  const mode = button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game')
  if (await mode.getAttribute('aria-pressed') !== 'true') await enter(mode)
}

/** Start with the same fixed health and camera fixture for both HUD editors. */
export async function openHudEditor({ application, page, fixture, chooseCommand, enter, dismissToasts }, boundArtwork = false) {
  const module = join(fixture, 'hud-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/hud-fixture.ts'],
    outfile: module, logOverride: { 'empty-import-meta': 'silent' } })
  const { portable, ids } = createRequire(import.meta.url)(module).makeHudEditorFixture(boundArtwork)
  const sourcePath = join(fixture, 'hud-fixture.chorono.json')
  await writeFile(sourcePath, JSON.stringify(portable))
  const release = button(page, 'Close release notes')
  await page.addLocatorHandler(release, () => release.press('Enter'))
  await enter(button(page, 'Open editor'))
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1440, 900))
  await openHudFile(page, sourcePath, { chooseCommand, enter })
  await dismissToasts(page)
  return { ids, window }
}

/** Author the screen HUD at 200% through Game Settings. Check that Apply
 * creates one source undo step, including the independent 2D source link. */
export async function authorHud({ application, page, directory, fixture, chooseCommand, enter, tabTo, compact,
  capture, dismissToasts, saveProject }) {
  const { ids, window } = await openHudEditor({ application, page, fixture, chooseCommand, enter, dismissToasts })
  const editedPath = join(fixture, 'hud-edited.chorono.json')
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(button(settings, 'Gameplay'))
  await compact(application, page)
  const hudScreen = settings.getByRole('combobox', { name: 'HUD screen', exact: true })
  await tabTo(page, hudScreen)
  await hudScreen.selectOption({ label: 'Built-in Health HUD' })
  const picker = settings.getByRole('combobox', { name: 'HUD composition', exact: true })
  await tabTo(page, picker)
  assert.deepEqual(await picker.selectOption({ label: 'Health card artwork' }), [ids.composition])
  await settings.getByRole('textbox', { name: 'Health label', exact: true }).fill('Vitality')
  for (const [name, value] of [['Safe area top', '10'], ['Safe area left', '5']]) {
    const input = settings.getByRole('textbox', { name, exact: true })
    await input.focus()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
    assert.equal(Number((await input.inputValue()).replace(/[^0-9.]/g, '')), Number(value))
  }
  const apply = button(settings, 'Apply')
  await settings.getByRole('region', { name: 'HUD design preview', exact: true })
    .evaluate(node => node.scrollIntoView({ block: 'start' }))
  await capture(application, page, directory, '01-hud-settings-200.png')
  await tabTo(page, apply)
  await page.keyboard.press('Enter')
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth >= 1400)
  await settings.getByRole('region', { name: 'HUD source', exact: true }).evaluate(node => node.scrollIntoView({ block: 'start' }))
  await capture(application, page, directory, '02-hud-settings.png')
  await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(button(explorer, 'Undo'))
  const undone = await saveProject(application, page, join(fixture, 'hud-undone.chorono.json'))
  assert.equal(undone.editorSession.gameWorkspace.present.games[0].settings.hud, undefined)
  await enter(button(explorer, 'Redo'))
  const edited = await saveProject(application, page, editedPath)
  const state = edited.editorSession.gameWorkspace
  const hud = state.present.games[0].settings.hud
  assert.equal(state.past.length, 1)
  assert.deepEqual(hud, { version: 1, compositionId: ids.composition, safeArea: { top: .1, right: 0, bottom: 0, left: .05 },
    health: { label: 'Vitality', anchorX: 'left', anchorY: 'top', width: 360, height: 104, marginX: 12, marginY: 20 } })
  await openHudFile(page, editedPath, { chooseCommand, enter })
  await chooseCommand(page, 'Game', 'Game Settings…')
  await enter(button(settings, 'Gameplay'))
  assert.equal(await settings.getByRole('combobox', { name: 'HUD composition', exact: true }).inputValue(), ids.composition)
  await enter(button(settings, 'Open Source'))
  await settings.waitFor({ state: 'hidden' })
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await page.waitForFunction(node => node.getAttribute('aria-pressed') === 'true',
    await button(modes, '2D Graphics').elementHandle())
  await enter(button(modes, 'Game'))
  return { ids, state }
}

/** Compare the rendered design box before and after a real physics-triggered
 * heal while the tracking camera moves along the level. */
export async function verifyEditorHud({ page, ids, enter, portrait = false, capture }) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  assert.equal(await hudRegion(viewport).count(), 0)
  const play = button(viewport, 'Play')
  await page.waitForFunction(control => !control.disabled, await play.elementHandle())
  await enter(play)
  const hud = hudRegion(viewport)
  const camera = viewport.getByLabel('Runtime Camera2D', { exact: true })
  const actor = viewport.locator(`[data-game-actor="${ids.player}"]`)
  const sample = async () => ({
    box: await hud.evaluate(node => ['X', 'Y', 'Width', 'Height'].map(key => Number(node.dataset['gameHud' + key]))),
    health: Number(await hud.getAttribute('data-game-hud-health')),
    camera: Number(await camera.getAttribute('data-game-camera-x')),
  })
  await hud.getByText('85', { exact: true }).waitFor()
  await hud.locator('canvas').waitFor()
  assert.equal(await hud.evaluate(node => getComputedStyle(node).pointerEvents), 'none')
  const before = await sample()
  assert.deepEqual(before, { box: portrait ? tall : wide, health: 85, camera: 640 })
  await page.keyboard.down('ArrowRight')
  try {
    await hud.getByText('100', { exact: true }).waitFor()
    await page.waitForFunction(node => Number.parseFloat(node.style.left) >= 1060, await actor.elementHandle())
  } finally { await page.keyboard.up('ArrowRight') }
  await enter(button(viewport, 'Pause'))
  const after = await sample()
  assert.deepEqual(after.box, before.box)
  assert.equal(after.health, 100)
  assert.ok(after.camera >= 980)
  await capture()
  await enter(button(viewport, 'Stop'))
  await viewport.getByLabel('Game preview status').getByText('Editing', { exact: true }).waitFor()
  assert.equal(await hud.count(), 0)
  return { before, after }
}

/** Sample canvas pixels at independently calculated proportions under Fit.
 * The berry artwork and bar distinguish the screen layer from the camera
 * world. Detect the amber landmark crossing the world frame separately. */
function sampleHudPicture({ canvas, design, box, waitForLandmark, waitForArtwork }) {
  const context = canvas.getContext('2d')
  const scale = Math.min(canvas.width / design[0], canvas.height / design[1])
  const left = (canvas.width - design[0] * scale) / 2
  const top = (canvas.height - design[1] * scale) / 2
  const pixel = (x, y) => [...context.getImageData(Math.round(left + x * scale), Math.round(top + y * scale), 1, 1).data]
  const [x, y, width] = box
  const line = context.getImageData(Math.ceil(left), Math.round(top + design[1] * (200 - 90) / 360 * scale),
    Math.floor(design[0] * scale) - 2, 1).data
  let landmark = false
  for (let index = 0; index < line.length; index += 4) {
    if (line[index] === 248 && line[index + 1] === 180 && line[index + 2] === 82) { landmark = true; break }
  }
  if (waitForLandmark) return landmark
  const art = pixel(x + width / 2, y + 59)
  if (waitForArtwork) return art[0] > 125 && art[0] < 142 && art[1] < 65 && art[2] > 100
  return { art, barEnd: pixel(x + 320, y + 82), landmark }
}

/** Verify visible output and its accessible value from a real web or
 * macOS player. The same pinned bytes support both profiles. */
export async function verifyStandaloneHud(page, screenshot, portrait = false) {
  await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await button(page, 'Start').click()
  const meter = page.getByRole('meter', { name: 'Vitality', exact: true })
  const canvas = page.getByLabel('Game viewport', { exact: true })
  await canvas.waitFor()
  await page.waitForFunction(node => node.value === 85, await meter.elementHandle())
  const input = { canvas: await canvas.elementHandle(), box: portrait ? tall : wide, design: portrait ? [1080, 1920] : [1920, 1080] }
  await page.waitForFunction(sampleHudPicture, { ...input, waitForArtwork: true })
  const before = await page.evaluate(sampleHudPicture, input)
  assert.equal(before.landmark, false)
  assert.deepEqual(before.barEnd, [39, 56, 75, 255])
  await page.keyboard.down('ArrowRight')
  try {
    await page.waitForFunction(node => node.value === 100, await meter.elementHandle())
    await page.waitForFunction(sampleHudPicture, { ...input, waitForLandmark: true })
  } finally { await page.keyboard.up('ArrowRight') }
  const after = await page.evaluate(sampleHudPicture, input)
  assert.deepEqual(after.art, before.art)
  assert.deepEqual(after.barEnd, [250, 154, 144, 255])
  assert.equal(after.landmark, true)
  await page.screenshot({ path: screenshot })
  return { before, after, health: [85, 100] }
}
