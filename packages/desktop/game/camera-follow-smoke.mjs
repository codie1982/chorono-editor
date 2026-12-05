import assert from 'node:assert/strict'
import { join } from 'node:path'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const palette = [
  { name: 'Amber marker', x: 1100, color: '#f8b452' },
  { name: 'Mint marker', x: 2200, color: '#4bd6bc' },
]

/** Build a technical map using the actual editor from a blank setup. None of
 * the authored follow settings, geometry or marker colors come from injection. */
export async function authorCameraFollow({ application, page, fixture, directory, enter, tabTo, runGameSetup, chooseCommand,
  editField, selectComponent, openProfileMenu, sceneMenuItem, showPanel, compact, capture, saveProject, dismissToasts }) {
  const nativeWindow = await application.browserWindow(page)
  const wide = async () => {
    await nativeWindow.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
    await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
  }
  await wide()
  const notes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(notes, () => notes.press('Enter'))
  await enter(button(page, 'Open editor'))
  await enter(button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game'))
  const title = 'Camera follow verification'
  await runGameSetup(page, title, { landscapeProfile: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const save = name => saveProject(application, page, join(fixture, `camera-${name}.chorono.json`))
  await enter(button(explorer, 'Level properties'))
  await editField(inspector, 'Level width', 2400)
  await enter(button(explorer, 'Add player'))
  await editField(inspector, 'X', 640)
  await editField(inspector, 'Y', 270)
  await selectComponent(inspector, 'Player motion')
  await editField(inspector, 'Player speed', 600)
  await enter(button(explorer, 'Add wall'))
  await editField(inspector, 'Object name', 'East wall')
  await editField(inspector, 'X', 2336)
  await editField(inspector, 'Y', 270)
  await selectComponent(inspector, 'Box collider')
  await editField(inspector, 'Collider width', 40)
  await editField(inspector, 'Collider height', 140)

  for (const marker of palette) {
    await sceneMenuItem(await openProfileMenu(page, viewport, 'Create'), 'Rectangle').click()
    await editField(inspector, 'Object name', marker.name)
    await editField(inspector, 'X', marker.x)
    await editField(inspector, 'Y', 145)
    await selectComponent(inspector, '2D shape')
    await editField(inspector, 'Shape width', 64)
    await editField(inspector, 'Shape height', 64)
    await inspector.getByLabel('Shape color', { exact: true }).fill(marker.color)
  }
  await enter(button(explorer, 'Game Camera'))
  await editField(inspector, 'Camera center X', 640)
  await editField(inspector, 'Camera center Y', 270)
  await editField(inspector, 'Camera view height', 360)
  const target = inspector.getByRole('combobox', { name: 'Follow Target', exact: true })
  const [playerId] = await target.selectOption({ label: 'Player' })
  await editField(inspector, 'Dead Zone X', 80)
  await editField(inspector, 'Dead Zone Y', 24)
  assert.equal(await inspector.getByRole('combobox', { name: 'Camera Bounds', exact: true }).inputValue(), 'level')

  await dismissToasts(page)
  await compact(application, page)
  await showPanel(page, 'Game Inspector', inspector)
  const smoothing = field(inspector, 'Smoothing')
  await target.focus()
  await tabTo(page, smoothing)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('0.35')
  await page.keyboard.press('Enter')
  assert.equal(Number(await smoothing.inputValue()), 0.35)
  await capture(application, page, directory, '01-camera-inspector-200.png')
  await wide()
  const smoothPreview = await verifyCameraInEditor({ page, viewport, playerId, enter, smoothing: true })
  await capture(application, page, directory, '02-camera-damped-preview.png')
  await enter(button(viewport, 'Stop'))
  await viewport.getByLabel('Game preview status').getByText('Editing', { exact: true }).waitFor()
  await enter(button(explorer, 'Undo'))
  await page.waitForFunction(input => Number(input.value) === 0, await smoothing.elementHandle())
  await enter(button(explorer, 'Redo'))
  await page.waitForFunction(input => Number(input.value) === 0.35, await smoothing.elementHandle())
  await enter(button(explorer, 'Undo'))
  await page.waitForFunction(input => Number(input.value) === 0, await smoothing.elementHandle())

  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(button(settings, 'Camera'))
  await settings.getByRole('region', { name: 'Camera follow and bounds', exact: true }).getByText('Player', { exact: true }).waitFor()
  await capture(application, page, directory, '03-camera-settings.png')
  await enter(button(settings, 'Edit Camera2D in Scene'))
  await settings.waitFor({ state: 'hidden' })
  await viewport.locator('[data-game-camera-dead-zone]').waitFor()
  await viewport.locator('[data-game-camera-bounds]').waitFor()
  await capture(application, page, directory, '04-camera-scene-off-frame.png')
  const portable = await save('follow-landscape')
  assert.deepEqual(portable.editorSession.gameWorkspace.present.levels[0].camera2d.follow,
    { targetId: playerId, deadZone: { x: 80, y: 24 }, smoothingSeconds: 0, bounds: { kind: 'level' } })
  return { title, playerId, portable, smoothPreview }
}

/** Verify a post-collision camera using actual viewport reads. The live
 * sampled center is observed after Pause synchronizes the rendered actor. */
export async function verifyCameraInEditor({ page, playerId, enter, viewport = page.getByRole('region', { name: 'Game viewport', exact: true }),
  smoothing = false, portrait = false, onTerminal }) {
  const play = button(viewport, 'Play')
  await page.waitForFunction(control => !control.disabled, await play.elementHandle())
  await enter(play)
  const camera = viewport.getByLabel('Runtime Camera2D', { exact: true })
  const actor = viewport.locator(`[data-game-actor="${playerId}"]`)
  const cameraNode = await camera.elementHandle()
  const actorNode = await actor.elementHandle()
  const sample = async () => ({
    player: await actor.evaluate(node => Number.parseFloat(node.style.left)),
    center: Number(await camera.getAttribute('data-game-camera-x')),
    width: Number(await camera.getAttribute('data-game-camera-width')),
  })
  await page.waitForFunction(node => Number(node.dataset.gameCameraX) === 640, cameraNode)
  await page.keyboard.down('ArrowRight')
  try {
    await page.waitForFunction(node => Number.parseFloat(node.style.left) >= 900, actorNode)
  } finally { await page.keyboard.up('ArrowRight') }
  await enter(button(viewport, 'Pause'))
  const first = await sample()
  if (smoothing) {
    assert.ok(first.center > 640 && first.center < first.player - 80)
    return first
  }
  assert.ok(Math.abs(first.center - (first.player - 80)) < 0.01)
  assert.ok(Math.abs(first.width - (portrait ? 202.5 : 640)) < 0.01)
  await enter(button(viewport, 'Resume'))
  await page.keyboard.down('ArrowRight')
  try { await page.waitForFunction(node => Number.parseFloat(node.style.left) >= 2299.99, actorNode) }
  finally { await page.keyboard.up('ArrowRight') }
  await enter(button(viewport, 'Pause'))
  const terminal = await sample()
  assert.ok(Math.abs(terminal.player - 2300) < 0.01)
  assert.ok(Math.abs(terminal.center - (portrait ? 2220 : 2080)) < 0.01)
  await onTerminal?.()
  await enter(button(viewport, 'Stop'))
  await viewport.getByLabel('Game preview status').getByText('Editing', { exact: true }).waitFor()
  return { first, terminal }
}

/** Set the private preview device and verify its resolution without editing
 * the authored display or the camera coverage. */
export async function usePortraitPreview(page, enter) {
  await enter(button(page, 'Preview device'))
  const settings = page.getByRole('dialog', { name: 'Game Preview Settings', exact: true })
  await settings.getByRole('combobox', { name: 'Preview resolution', exact: true }).selectOption('portrait')
  await enter(button(settings, 'Done'))
  await settings.waitFor({ state: 'hidden' })
}

/** Save an explicit portrait design in the Game's ordinary Display editor. */
export async function setPortraitCameraDesign(page, chooseCommand, enter) {
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(button(settings, 'Display & Window'))
  await settings.getByRole('combobox', { name: 'Resolution preset', exact: true }).selectOption('portrait')
  await enter(button(settings, 'Apply'))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
}

/** Measure the actual exported picture. Canvas backing can be downsampled and
 * letterboxed, so report the center in the contained design frame. */
function scanWorldRow({ node, ratio, worldY, rgb, expected }) {
  const { width, height } = node
  const designHeight = Math.min(height, width / ratio)
  const designWidth = designHeight * ratio
  const top = (height - designHeight) / 2
  const y = Math.round(top + (worldY - 90) / 360 * designHeight)
  const { data } = node.getContext('2d').getImageData(0, y, width, 1)
  let left = width, right = -1
  for (let index = 0; index < width; index++) {
    const offset = index * 4
    if (data[offset] === rgb[0] && data[offset + 1] === rgb[1] && data[offset + 2] === rgb[2] && data[offset + 3] === 255) {
      left = Math.min(left, index)
      right = Math.max(right, index)
    }
  }
  if (right < left) return false
  const center = ((left + right + 1) / 2 - (width - designWidth) / 2) / designWidth
  return expected === undefined ? center : Math.abs(center - expected) < 0.006 && center
}

export async function verifyStandaloneCamera(page, source, screenshot, portrait = false) {
  await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), source.title)
  await button(page, 'Start').click()
  const canvas = page.getByLabel('Game viewport', { exact: true })
  await canvas.waitFor()
  const node = await canvas.elementHandle(), ratio = portrait ? 9 / 16 : 16 / 9
  const player = { node, ratio, worldY: 270, rgb: [134, 211, 255] }
  const amber = { node, ratio, worldY: 145, rgb: [248, 180, 82] }
  const mint = { node, ratio, worldY: 145, rgb: [75, 214, 188] }
  await page.waitForFunction(scanWorldRow, { ...player, expected: 0.5 })
  assert.equal(await page.evaluate(scanWorldRow, amber), false)
  assert.equal(await page.evaluate(scanWorldRow, mint), false)
  const expected = 0.5 + (portrait ? 80 / 202.5 : 220 / 640)
  const expectedMarker = 0.5 + (portrait ? -20 / 202.5 : 120 / 640)
  await page.keyboard.down('ArrowRight')
  try {
    await page.waitForFunction(scanWorldRow, amber)
    await page.waitForFunction(scanWorldRow, { ...player, expected })
    await page.waitForFunction(scanWorldRow, { ...mint, expected: expectedMarker })
  } finally { await page.keyboard.up('ArrowRight') }
  const center = await page.evaluate(scanWorldRow, player)
  const marker = await page.evaluate(scanWorldRow, mint)
  assert.ok(Math.abs(center - expected) < 0.006)
  assert.ok(Math.abs(marker - expectedMarker) < 0.006)
  await page.screenshot({ path: screenshot })
  return { center, marker }
}
