import assert from 'node:assert/strict'
import { basename, join } from 'node:path'

const gameName = 'UI Screen Authoring Smoke'
const screenName = 'Workshop HUD'
const text = { name: 'Workshop label', content: 'Workshop', x: 36, y: 24, width: 300, height: 80, fontSize: 50 }
const shape = { name: 'Status plate', x: 48, y: 64, width: 300, height: 80 }
const display = { width: 1920, height: 1080, scaling: 'fit' }
const portraitDisplay = { width: 1080, height: 1920, scaling: 'fit' }
const safeArea = { top: .05, right: .05, bottom: .05, left: .05 }
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const box = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const select = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const check = (scope, name) => scope.getByRole('checkbox', { name, exact: true })
const workbench = page => page.getByRole('dialog', { name: 'UI Screen', exact: true })
const library = page => page.getByRole('region', { name: 'Content Library', exact: true })
const uiFolder = page => button(library(page).getByRole('navigation', { name: 'Content Library sources', exact: true }), 'UI')
const gameTab = page => button(page.getByRole('navigation', { name: 'Editor mode', exact: true }), 'Game')
const screenCard = page => library(page).getByRole('button', { name: /^Workshop HUD UI Screen(?:\s|$)/ })
const screenLayers = dialog => dialog.locator('[data-game-ui-screen-element]')

/** Allow the first-run prompt to be dismissed before authoring or reopening. */
async function handleReleaseNotes(page) {
  const notes = button(page, 'Close release notes')
  await page.addLocatorHandler(notes, () => notes.press('Enter'))
}

/** Give the shipped workbench room to show the entire design, hierarchy and Inspector. */
async function useWideWindow(application, page) {
  const window = await application.browserWindow(page)
  await window.evaluate(browserWindow => {
    browserWindow.webContents.setZoomFactor(1)
    browserWindow.setContentSize(1440, 900)
  })
  await page.waitForFunction(() => innerWidth >= 1400 && innerHeight >= 850)
}

/** Read a committed value from the same ScrubInput the author uses. */
async function verifyNumber(page, dialog, name, expected) {
  const input = box(dialog, name)
  await page.waitForFunction(({ node, value }) => Number(node.value) === value,
    { node: await input.elementHandle(), value: expected })
}

/** A 5% design inset on each side leaves 90% of the design available.
 * Compare real rendered bounds to independent artboard and anchor calculations.
 * The ±1.5 px tolerance allows CSS subpixel rounding and frame borders. */
async function measureFrame(dialog, ids, aspect, authored = display) {
  const device = dialog.locator('[data-game-ui-screen-frame]')
  const board = dialog.locator('[data-game-ui-screen-design-frame]')
  const guide = dialog.locator('[data-game-ui-screen-safe-area]')
  const layer = id => dialog.locator(`[data-game-ui-screen-element="${id}"]`)
  await guide.waitFor()
  const [frame, design, safe, label, plate] = await Promise.all(
    [device, board, guide, layer(ids.text), layer(ids.shape)].map(locator => locator.boundingBox()))
  assert.ok(frame && design && safe && label && plate, 'Device, artboard, guide and both layers must be rendered.')
  const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1.5,
    `${label}: ${actual} CSS px, expected ${expected} ± 1.5 CSS px.`)
  near(frame.width, frame.height * aspect, 'Device width')
  const scale = Math.min(frame.width / authored.width, frame.height / authored.height)
  near(design.width, authored.width * scale, 'Fit artboard width')
  near(design.height, authored.height * scale, 'Fit artboard height')
  near(design.x, frame.x + (frame.width - design.width) / 2, 'Centered artboard X')
  near(design.y, frame.y + (frame.height - design.height) / 2, 'Centered artboard Y')
  near(safe.x, design.x + .05 * design.width, 'Safe area left inset')
  near(safe.y, design.y + .05 * design.height, 'Safe area top inset')
  near(safe.width, .9 * design.width, 'Safe area width')
  near(safe.height, .9 * design.height, 'Safe area height')
  const expected = { text: [authored.width * .05 + text.x, authored.height * .05 + text.y],
    shape: [authored.width * .95 - shape.width - shape.x, authored.height * .95 - shape.height - shape.y] }
  near(label.x, design.x + expected.text[0] * scale, 'Top-left text X')
  near(label.y, design.y + expected.text[1] * scale, 'Top-left text Y')
  near(plate.x, design.x + expected.shape[0] * scale, 'Bottom-right shape X')
  near(plate.y, design.y + expected.shape[1] * scale, 'Bottom-right shape Y')
  near(plate.width, shape.width * scale, 'Shape width')
  near(plate.height, shape.height * scale, 'Shape height')
  return { expectedDesignPositions: expected, device: frame, artboard: design, safeArea: safe, text: label, shape: plate }
}

/** Author from a blank Game through the native dialog, hierarchy and Inspector.
 * Device previews are transient and a single Undo restores the last width edit. */
export async function authorUiScreen({ application, page, fixture, directory, enter, tabTo, compact, capture,
  verifyFocus, runGameSetup, editField, saveProject }) {
  await handleReleaseNotes(page)
  await enter(button(page, 'Open editor'))
  await useWideWindow(application, page)
  await gameTab(page).click({ trial: true })
  await enter(gameTab(page))
  await runGameSetup(page, gameName, { landscapeProfile: true })
  await enter(uiFolder(page))
  await enter(button(library(page).getByRole('group', { name: 'Content Library actions', exact: true }), 'Add'))
  await enter(page.getByRole('menuitem', { name: 'UI Screen', exact: true }))
  const create = page.getByRole('dialog', { name: 'New UI Screen', exact: true })
  const name = box(create, 'Screen name')
  await tabTo(page, name)
  await name.fill(screenName)
  const role = select(create, 'Screen role')
  assert.deepEqual(await role.locator('option').evaluateAll(options => options.map(option => option.value)),
    ['hud', 'main-menu', 'loading', 'pause', 'result'])
  await tabTo(page, role)
  await role.selectOption('hud')
  const [creationDialog, creationName, creationRole] = await Promise.all([create, name, role].map(locator => locator.boundingBox()))
  assert.ok(creationDialog && creationName && creationRole && creationDialog.height <= 300
    && creationName.height >= 24 && creationName.height <= 42 && creationRole.height >= 24 && creationRole.height <= 42
    && creationName.y + creationName.height <= creationRole.y,
    `The creation form must size to its two fields. ${JSON.stringify({ creationDialog, creationName, creationRole })}`)
  await capture(application, page, directory, '01-new-ui-screen.png')
  await enter(button(create, 'Create Screen'))
  await create.waitFor({ state: 'hidden' })
  const dialog = workbench(page)
  await dialog.waitFor()
  assert.equal(await screenLayers(dialog).count(), 0)
  await capture(application, page, directory, '02-blank-ui-screen.png')

  await enter(button(dialog, 'Add Text'))
  await editField(dialog, 'Layer name', text.name)
  const content = box(dialog, 'Text content')
  await content.fill(text.content)
  await content.press('Tab')
  // A checkbox may already be checked by the authored default.
  await check(dialog, 'Use safe area').check()
  await select(dialog, 'Anchor').selectOption('left-top')
  for (const [name, value] of [['X offset', text.x], ['Y offset', text.y], ['Width', text.width], ['Height', text.height]]) {
    await editField(dialog, name, value)
  }
  await editField(dialog, 'Font size', text.fontSize)
  await screenLayers(dialog).getByText(text.content, { exact: true }).waitFor()
  const textId = await screenLayers(dialog).getAttribute('data-game-ui-screen-element')

  await enter(button(dialog, 'Add Shape'))
  await editField(dialog, 'Layer name', shape.name)
  await select(dialog, 'Shape type').selectOption('ellipse')
  await select(dialog, 'Anchor').selectOption('right-bottom')
  await check(dialog, 'Use safe area').check()
  for (const [name, value] of [['X offset', shape.x], ['Y offset', shape.y], ['Height', shape.height], ['Width', 278]]) {
    await editField(dialog, name, value)
  }
  const shapeId = await screenLayers(dialog).nth(1).getAttribute('data-game-ui-screen-element')
  const ids = { text: textId, shape: shapeId }
  assert.ok(ids.text && ids.shape && ids.text !== ids.shape)

  await compact(application, page)
  const width = box(dialog, 'Width')
  await enter(button(dialog, shape.name))
  await tabTo(page, width)
  await verifyFocus(page, width)
  const [hierarchy, canvas, frame, inspector] = await Promise.all([
    dialog.getByRole('complementary', { name: 'UI Screen hierarchy', exact: true }),
    dialog.getByRole('region', { name: 'Screen canvas', exact: true }),
    dialog.locator('[data-game-ui-screen-frame]'),
    dialog.getByRole('complementary', { name: 'UI Screen Inspector', exact: true }),
  ].map(locator => locator.boundingBox()))
  assert.ok(hierarchy && canvas && frame && inspector && hierarchy.y + hierarchy.height <= canvas.y + 1
    && frame.y + frame.height <= canvas.y + canvas.height + 1 && canvas.y + canvas.height <= inspector.y + 1,
    `At 200% the hierarchy, preview frame and Inspector must occupy separate rows. ${JSON.stringify({ hierarchy, canvas, frame, inspector })}`)
  const compactLayout = { hierarchy, canvas, frame, inspector }
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(String(shape.width))
  await page.keyboard.press('Enter')
  await verifyNumber(page, dialog, 'Width', shape.width)
  await width.focus()
  await verifyFocus(page, width)
  await capture(application, page, directory, '03-layout-keyboard-200.png')
  await enter(button(dialog, 'Undo'))
  await verifyNumber(page, dialog, 'Width', 278)
  assert.equal(await select(dialog, 'Anchor').inputValue(), 'right-bottom')
  assert.equal(await screenLayers(dialog).count(), 2)
  await enter(button(dialog, 'Redo'))
  await verifyNumber(page, dialog, 'Width', shape.width)
  await width.focus()
  await useWideWindow(application, page)
  await verifyFocus(page, width)

  const preview = select(dialog, 'Preview device')
  const guides = check(dialog, 'Safe area guides')
  await guides.check()
  const landscape = await measureFrame(dialog, ids, 16 / 9)
  await capture(application, page, directory, '04-ui-screen-landscape.png')
  await preview.selectOption('9:16')
  const portrait = await measureFrame(dialog, ids, 9 / 16)
  await capture(application, page, directory, '05-ui-screen-portrait-device.png')
  await preview.selectOption('1:1')
  const square = await measureFrame(dialog, ids, 1)
  await guides.uncheck()
  await dialog.locator('[data-game-ui-screen-safe-area]').waitFor({ state: 'hidden' })
  assert.equal(await screenLayers(dialog).count(), 2)
  await guides.check()
  await preview.selectOption('design')
  await enter(button(dialog, 'Undo'))
  await verifyNumber(page, dialog, 'Width', 278)
  await enter(button(dialog, 'Redo'))
  await verifyNumber(page, dialog, 'Width', shape.width)
  await enter(button(dialog, 'Screen settings'))
  await select(dialog, 'Resolution preset').selectOption('portrait')
  await verifyNumber(page, dialog, 'Design width', portraitDisplay.width)
  await verifyNumber(page, dialog, 'Design height', portraitDisplay.height)
  const authoredPortrait = await measureFrame(dialog, ids, 9 / 16, portraitDisplay)
  await capture(application, page, directory, '06-ui-screen-authored-portrait.png')
  await enter(button(dialog, 'Undo'))
  await verifyNumber(page, dialog, 'Design width', display.width)
  await verifyNumber(page, dialog, 'Design height', display.height)
  await enter(button(dialog, 'Close'))
  await dialog.waitFor({ state: 'hidden' })
  const card = screenCard(page)
  await card.waitFor()
  const portablePath = join(fixture, 'ui-screen-authored.chorono.json')
  const workspace = (await saveProject(application, page, portablePath)).editorSession.gameWorkspace
  const [screen] = workspace.present.uiScreens
  assert.equal(workspace.present.uiScreens.length, 1)
  assert.equal(await card.getAttribute('data-library-item'), `ui-screen/${screen.id}`)
  assert.equal(screen.version, 1)
  assert.equal(screen.name, screenName)
  assert.equal(screen.role, 'hud')
  assert.deepEqual(screen.display, display)
  assert.deepEqual(screen.safeArea, safeArea)
  assert.deepEqual(screen.elements.map(({ id, kind, width, height, x, y, anchorX, anchorY, safeArea: useSafeArea }) =>
    ({ id, kind, width, height, x, y, anchorX, anchorY, useSafeArea })), [
    { id: ids.text, kind: 'text', width: text.width, height: text.height, x: text.x, y: text.y,
      anchorX: 'left', anchorY: 'top', useSafeArea: true },
    { id: ids.shape, kind: 'shape', width: shape.width, height: shape.height, x: shape.x, y: shape.y,
      anchorX: 'right', anchorY: 'bottom', useSafeArea: true },
  ])
  assert.equal(screen.elements[0].text, text.content)
  assert.equal(screen.elements[0].fontSize, text.fontSize)
  assert.equal(screen.elements[1].shape, 'ellipse')
  assert.equal(workspace.present.libraryFolders[`ui-screen/${screen.id}`], 'game/ui')
  return { portablePath, workspace, screen, ids, landscape, portrait, square, authoredPortrait, compactLayout,
    creationForm: { dialog: creationDialog, name: creationName, role: creationRole } }
}

/** Reopen through the portable chooser or the native folder project center in
 * another Electron profile, then check visible layout and the round-tripped history. */
export async function verifyReopenedUiScreen({ application, page, directory, fixture, authored, enter, chooseCommand,
  capture, saveProject, dismissToasts, folder, chooseNativeFolder }) {
  await handleReleaseNotes(page)
  if (folder) {
    await chooseNativeFolder(application, folder)
    const center = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
    await enter(button(center, 'Open Project Folder…'))
    await center.waitFor({ state: 'hidden' })
  } else {
    await enter(button(page, 'Open editor'))
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
    await picker.setFiles(authored.portablePath)
    await page.getByText(`Loaded scene from ${basename(authored.portablePath)}`, { exact: true }).waitFor()
  }
  await useWideWindow(application, page)
  await gameTab(page).click({ trial: true })
  if (await gameTab(page).getAttribute('aria-pressed') !== 'true') await enter(gameTab(page))
  await dismissToasts(page)
  await enter(uiFolder(page))
  const card = screenCard(page)
  assert.equal(await card.getAttribute('data-library-item'), `ui-screen/${authored.screen.id}`)
  await enter(card)
  const dialog = workbench(page)
  await dialog.waitFor()
  assert.equal(await select(dialog, 'Preview device').inputValue(), 'design')
  await check(dialog, 'Safe area guides').check()
  await measureFrame(dialog, authored.ids, 16 / 9)
  await enter(button(dialog, shape.name))
  await verifyNumber(page, dialog, 'Width', shape.width)
  assert.equal(await select(dialog, 'Anchor').inputValue(), 'right-bottom')
  await capture(application, page, directory, folder ? '08-ui-screen-folder-reopen.png' : '07-ui-screen-portable-reopen.png')
  await enter(button(dialog, 'Close'))
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(node => document.activeElement === node, await card.elementHandle())
  const saved = await saveProject(application, page, join(fixture, folder ? 'ui-screen-folder-roundtrip.chorono.json' : 'ui-screen-portable-roundtrip.chorono.json'))
  assert.deepEqual(saved.editorSession.gameWorkspace, authored.workspace)
}
