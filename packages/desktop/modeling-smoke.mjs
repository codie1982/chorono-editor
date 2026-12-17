import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'
import { expect } from 'playwright/test'
import { chooseCommand, createNamedScene, exerciseSceneCameraLights, finishNumericPrimitive, openGraphicsCanvas, saveProject, saveModelGlb, smokePort } from './smoke.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const directory = resolve(process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? join(root, 'build/desktop'))
const fixture = resolve(process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? join(root, 'test-results/modeling/modeling.chorono.json'))
const executablePath = join(directory, 'mac-arm64/Chorono Editor.app/Contents/MacOS/Chorono Editor')
const version = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8')).version
const cases = [
  ['Mirror', 'Plane offset X (cm)', 10], ['Shell', 'Outer (cm)', 12], ['Bevel', 'Width (radius) (cm)', 7],
  ['Array', 'Step X (cm)', 180], ['Bend', 'Bend angle (degrees)', 15], ['Sweep', 'Total twist (degrees)', 15],
  ['Lathe', 'Revolution angle (degrees)', 240], ['Path', 'Total twist (degrees)', 15],
  ['Skin', 'Pose rotation Z (degrees)', 20], ['Inset', 'Inset 1 (cm)', 7], ['Subdivision', 'Render Levels', 3],
]

/** Open an actual portable project through the normal Electron file chooser. */
async function openProject(page, path) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(path)
  await page.getByRole('treeitem', { name: 'Acceptance composite', exact: true }).waitFor()
}

/** Route desktop commands to the same 3D panels at full and compact widths. */
async function exerciseDesktopModelMenus(application, page) {
  const navigation = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const modeling = navigation.getByRole('button', { name: 'Modeling', exact: true })
  const tools = page.getByRole('toolbar', { name: '3D modeling tools' })
  const navUvw = navigation.getByRole('button', { name: 'UVW Map', exact: true })
  await modeling.focus()
  await page.keyboard.press('Tab')
  await expect(navUvw).toBeFocused()
  await tools.getByRole('button', { name: 'Object Tools', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(tools.getByRole('button', { name: 'Snap Off', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(tools.getByRole('button', { name: 'Selection Area', exact: true })).toBeFocused()
  const layoutRow = await navigation.boundingBox(), commandRow = await tools.boundingBox()
  assert.ok(layoutRow.y + layoutRow.height <= commandRow.y)
  await tools.getByRole('button', { name: 'Selection Area', exact: true }).press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Rectangular Selection', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(tools.getByRole('button', { name: 'Selection Area', exact: true })).toBeFocused()

  const dock = page.getByRole('region', { name: '3D panel workspace', exact: true })
  const palette = dock.locator('[data-dock-leaf][data-panel="modeling-toolbox"]')
  const dockPlacement = tools.getByRole('button', { name: 'Modeling Toolbox Placement', exact: true })
  const viewportLeaf = dock.locator('[data-dock-leaf][data-panel="viewport"]')
  const place = async edge => {
    await dockPlacement.press('Enter')
    await page.getByRole('menuitem', { name: `Dock toolbox ${edge}`, exact: true }).click()
    await expect(palette).toBeVisible()
    const pane = await viewportLeaf.boundingBox(), box = await palette.boundingBox()
    if (edge === 'left') assert.ok(box.x + box.width <= pane.x)
    if (edge === 'right') assert.ok(pane.x + pane.width <= box.x)
    if (edge === 'bottom') assert.ok(pane.y + pane.height <= box.y)
  }
  for (const edge of ['left', 'right', 'bottom']) await place(edge)
  await expect(palette.getByRole('button', { name: 'Select All', exact: true })).toBeEnabled()
  await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
  const mirror = await openPanelWindow(application, () => palette.getByRole('button', { name: 'Mirror…', exact: true }).click())
  await finishPanelWindow(mirror, page, () => mirror.getByRole('button', { name: 'Cancel Mirror', exact: true }).click())
  const array = await openPanelWindow(application, () => tools.getByRole('button', { name: 'Array…', exact: true }).click())
  await finishPanelWindow(array, page, () => array.getByRole('button', { name: 'Cancel Array', exact: true }).click())
  await page.screenshot({ path: join(directory, 'modeling-toolbox-bottom.png') })

  await chooseCommand(page, 'Rendering', 'Material Editor')
  await expect(navigation.getByRole('button', { name: 'Material', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(tools).toHaveCount(0)
  await expect(palette).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Material graph', exact: true })).toBeVisible()
  await chooseCommand(page, 'Window', 'Hide Material Slots')
  await chooseCommand(page, 'Rendering', 'Material Library')
  await expect(page.locator('[data-dock-leaf][data-panel="materials"]')).toBeVisible()

  await chooseCommand(page, 'Graph Editors', 'Curve Editor')
  const timeline = page.getByRole('region', { name: 'Content Timeline', exact: true })
  await expect(timeline).toBeVisible()
  if (await timeline.getByRole('tab', { name: 'Curve Editor', exact: true }).count() === 0) {
    await timeline.getByRole('button', { name: '+ Clip', exact: true }).click()
    await expect(timeline.getByRole('tabpanel', { name: '3D Curve Editor' })).toBeVisible()
    await chooseCommand(page, 'Edit', 'Undo')
  } else await expect(timeline.getByRole('tabpanel', { name: '3D Curve Editor' })).toBeVisible()

  await chooseCommand(page, 'Rendering', 'Render Settings')
  await expect(page.getByRole('region', { name: 'Chorono Render settings' })).toBeVisible()
  await chooseCommand(page, 'Modifiers', 'XForm')
  const stack = page.getByRole('region', { name: 'Modifier stack' })
  await expect(palette).toBeVisible()
  await chooseCommand(page, 'Window', 'Hide Modeling Toolbox')
  await expect(palette).toHaveCount(0)
  await expect(stack.getByRole('button', { name: /^Inspect XForm / })).toBeVisible()
  await chooseCommand(page, 'Edit', 'Undo')
  await expect(stack.getByRole('button', { name: /^Inspect XForm / })).toHaveCount(0)
  await stack.getByRole('button', { name: /^Inspect Mirror / }).waitFor()
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await chooseCommand(page, 'Create', 'Box')
  await expect(viewport.locator('canvas')).toHaveAttribute('data-cursor-kind', 'crosshair')
  await page.keyboard.press('Escape')
  await expect(viewport.locator('canvas')).not.toHaveAttribute('data-cursor-kind', 'crosshair')
  await chooseCommand(page, 'Views', 'Top View')
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Top')
  const help = navigation.getByRole('link', { name: /^Help: 3D/ })
  await expect(help).toBeVisible()
  assert.equal(new URL(await help.getAttribute('href')).pathname, '/docs/editor/3d/modeling')
  await chooseCommand(page, 'Tools', 'Lasso Selection')
  await expect(viewport.getByRole('button', { name: 'Lasso', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await chooseCommand(page, 'Tools', 'Rectangular Selection')

  const resize = (width, height) => application.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height])
  await resize(820, 560)
  const chooser = navigation.getByRole('combobox', { name: '3D workspace' })
  await expect(chooser).toBeVisible()
  await chooseCommand(page, 'Rendering', 'Material Editor')
  await expect(chooser).toHaveValue('material')
  await expect(page.getByRole('region', { name: 'Material graph', exact: true })).toBeVisible()
  await chooser.selectOption('modeling')
  const cameraTools = viewport.getByRole('group', { name: 'Camera navigation', exact: true })
  for (const name of ['Pan', 'Orbit', 'Dolly', 'Frame selection']) {
    await expect(cameraTools.getByRole('button', { name, exact: true })).toBeInViewport()
  }
  const snapWindow = await openPanelWindow(application, () => tools.getByRole('button', { name: 'Snap Off', exact: true }).click())
  await expect(snapWindow.getByRole('group', { name: '3D Snap', exact: true })).toBeVisible()
  await dockWindow(snapWindow, page)
  const snap = dock.getByRole('group', { name: '3D Snap', exact: true })
  await expect(snap).toBeVisible()
  const bounds = await snap.boundingBox()
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= await page.evaluate(() => innerWidth))
  await page.screenshot({ path: join(directory, 'modeling-compact-toolbar.png') })
  await chooseCommand(page, 'Window', 'Hide 3D Snap Settings')
  await dockPlacement.press('Enter')
  await page.getByRole('menuitem', { name: 'Dock toolbox right', exact: true }).click()
  const toolboxTab = dock.getByRole('tab', { name: 'Modeling Toolbox', exact: true })
  await expect(toolboxTab).toHaveAttribute('aria-selected', 'true')
  await expect(dock.getByRole('tabpanel', { name: 'Modeling Toolbox', exact: true })
    .getByRole('button', { name: 'Select All', exact: true })).toBeVisible()
  await chooseCommand(page, 'Window', 'Hide Modeling Toolbox')
  await resize(1440, 900)
  await expect(modeling).toBeVisible()
  await page.screenshot({ path: join(directory, 'modeling-toolbar.png') })
}

/** Exercise keyboard and physical pointer routing against the real viewport's
 * saved local camera. The fixture has one modeling pane at this point. */
async function exerciseViewportShortcuts(page, sceneId) {
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = viewport.locator('canvas'), host = canvas.locator('..')
  const navigation = viewport.getByRole('group', { name: 'Camera navigation', exact: true })
  const tools = viewport.getByRole('toolbar', { name: '3D viewport tools', exact: true })
  const camera = () => page.evaluate(id => {
    const prefix = 'chorono.modelViewport.v1.'
    const suffix = JSON.stringify([id, 'modeling']).slice(1)
    const key = Object.keys(localStorage).find(key => key.startsWith(prefix) && key.endsWith(',' + suffix))
    return key ? JSON.parse(localStorage.getItem(key)).panes[0].camera : undefined
  }, sceneId)
  const read = async () => {
    await expect.poll(camera).toBeDefined()
    return camera()
  }
  const drag = async (dx, dy, ...held) => {
    const bounds = await canvas.boundingBox(), x = bounds.x + bounds.width * .32, y = bounds.y + bounds.height * .58
    for (const key of held) await page.keyboard.down(key)
    try {
      await page.mouse.move(x, y); await page.mouse.down()
      try { await page.mouse.move(x + dx, y + dy, { steps: 4 }) } finally { await page.mouse.up() }
    } finally { for (const key of held.reverse()) await page.keyboard.up(key) }
  }

  for (const [key, view] of [['t', 'Top'], ['l', 'Left'], ['b', 'Bottom']]) {
    await host.press(key)
    await expect(viewport.getByLabel('Current viewport view')).toHaveText(view)
  }
  await chooseCommand(page, 'Views', 'Right View')
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Right')
  for (const [key, name] of [['w', 'Move'], ['e', 'Rotate'], ['r', 'Scale']]) {
    await host.press(key)
    await expect(tools.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
  await host.press('v')
  // Axis presets keep the nearest equivalent yaw to avoid a full-turn jump.
  await expect.poll(async () => (((await camera())?.yaw ?? NaN) % 360 + 360) % 360).toBe(90)

  const before = await read()
  await drag(40, 15, 'Meta')
  await expect.poll(async () => (await camera()).yaw).toBeCloseTo(before.yaw + 16)
  const orbited = await read()
  await drag(40, 15, 'Shift')
  await expect.poll(async () => (await camera()).targetY).not.toBe(orbited.targetY)
  assert.equal((await read()).yaw, orbited.yaw)
  await expect(tools.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute('aria-pressed', 'true')

  const cube = viewport.getByRole('group', { name: /^View cube;/ })
  await cube.press('t')
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Top')
  await expect(cube.getByRole('button', { name: 'Top view', exact: true })).toHaveAttribute('aria-keyshortcuts', 'T')
  await navigation.getByRole('button', { name: 'Pan', exact: true }).press('l')
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Left')

  const dolly = navigation.getByRole('button', { name: 'Dolly', exact: true })
  await host.focus()
  await page.keyboard.down('z')
  try {
    await expect.poll(async () => (await camera()).targetY).not.toBe(orbited.targetY)
    const framed = await read()
    await drag(0, 40, 'Shift')
    await expect.poll(async () => (await camera()).distance).toBeGreaterThan(framed.distance)
    await expect(dolly).toHaveAttribute('aria-pressed', 'false')
  } finally { await page.keyboard.up('z') }

  const startDistance = (await read()).distance
  await host.press('Shift+z')
  await expect(dolly).toHaveAttribute('aria-pressed', 'true')
  await drag(0, -40)
  await expect.poll(async () => (await camera()).distance).toBeLessThan(startDistance)
  const nearer = (await read()).distance
  await dolly.click()
  await expect(dolly).toHaveAttribute('aria-pressed', 'false')
  await expect(tools.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await drag(0, 40, 'Shift', 'z')
  await expect.poll(async () => (await camera()).distance).toBeGreaterThan(nearer)
  await expect(dolly).toHaveAttribute('aria-pressed', 'true')

  const beforeFrame = await read()
  await host.press('z')
  await expect.poll(camera).not.toEqual(beforeFrame)
  const framed = await read()
  assert.ok([framed.targetX, framed.targetY, framed.targetZ].every(Number.isFinite))
  await host.press('e')
  for (const name of ['Pan', 'Orbit', 'Dolly']) {
    const toggle = navigation.getByRole('button', { name, exact: true })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    const beforeDrag = await read()
    await drag(18, 24)
    const field = name === 'Pan' ? 'targetY' : name === 'Orbit' ? 'yaw' : 'distance'
    await expect.poll(async () => (await camera())[field]).not.toBe(beforeDrag[field])
    await toggle.click()
    await expect(tools.getByRole('button', { name: 'Rotate', exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
  const frame = navigation.getByRole('button', { name: 'Frame selection', exact: true })
  await frame.click()
  await expect(host).toBeFocused()
  await host.press('v')
}

/** Mirror an original through native project commands. Cancel is view-only;
 * Apply creates separately selectable copies with one undo checkpoint. */
async function exerciseObjectMirror(application, page) {
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const guide = viewport.getByLabel('Object Mirror preview bounds')
  const box = page.getByRole('treeitem', { name: 'Box', exact: true })
  const detail = page.getByRole('region', { name: 'Item detail editor', exact: true })
  const mirrorPanel = child => child.getByRole('region', { name: 'Object Mirror', exact: true }).last()
  const mirrorMenu = () => chooseCommand(page, 'Tools', 'Mirror…')

  const first = await openPanelWindow(application, mirrorMenu)
  const firstTool = mirrorPanel(first)
  await expect(firstTool.getByRole('checkbox', { name: 'Mirror X', exact: true })).toBeChecked()
  await expect(guide).toBeAttached()
  await finishPanelWindow(first, page, () => firstTool.press('Escape'))
  await expect(guide).toHaveCount(0)
  await expect(page.getByRole('treeitem', { name: /^Box Mirror/ })).toHaveCount(0)

  await viewport.locator('canvas').click({ button: 'right' })
  const context = await openPanelWindow(application, () => page.getByRole('menuitem', { name: 'Mirror…', exact: true }).click())
  await expect(guide).toBeAttached()
  await finishPanelWindow(context, page, () => context.getByRole('button', { name: 'Cancel Mirror', exact: true }).click())
  await expect(guide).toHaveCount(0)

  const resize = width => application.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setContentSize(value, 1000), width)
  await resize(820)
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  await expect(workspace.getByRole('combobox', { name: '3D workspace' })).toBeVisible()
  const compact = await openPanelWindow(application, mirrorMenu)
  const compactTool = mirrorPanel(compact)
  await expect(compactTool.getByRole('button', { name: 'Apply Mirror', exact: true })).toBeInViewport()
  const bounds = await compactTool.boundingBox()
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= await compact.evaluate(() => innerWidth))
  await compact.screenshot({ path: join(directory, 'modeling-object-mirror-compact.png') })
  await finishPanelWindow(compact, page, () => compactTool.getByRole('button', { name: 'Cancel Mirror', exact: true }).click())
  await resize(1440)
  await expect(workspace.getByRole('button', { name: 'Modeling', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Object Tools', exact: true }).click()
  const child = await openPanelWindow(application, () => page.getByRole('menuitem', { name: 'Mirror…', exact: true }).click())
  const tool = mirrorPanel(child)
  await tool.getByRole('checkbox', { name: 'Mirror Y', exact: true }).check()
  await tool.getByRole('checkbox', { name: 'Mirror Z', exact: true }).check()
  for (const axis of ['X', 'Y', 'Z']) {
    const field = tool.getByRole('textbox', { name: 'Plane ' + axis + ' (cm)', exact: true })
    await field.fill('140'); await field.press('Enter')
  }
  await expect(tool.getByRole('status')).toHaveText('3 new objects')
  await expect(guide.locator('g')).toHaveCount(3)
  await child.screenshot({ path: join(directory, 'modeling-object-mirror.png') })
  await finishPanelWindow(child, page, () => tool.getByRole('button', { name: 'Apply Mirror', exact: true }).click())
  const copies = page.getByRole('treeitem', { name: /^Box Mirror [XYZ]$/ })
  await expect(copies).toHaveCount(3)
  await expect(box).toBeVisible()
  await detail.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(copies).toHaveCount(0)
  await detail.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(copies).toHaveCount(3)
  await box.click()
}

/** Exercise the real menus and compare viewport pixels before any source edit. */
async function exerciseViewportQuickControls(page) {
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = viewport.locator('canvas'), host = canvas.locator('..')
  const preferences = viewport.getByRole('button', { name: 'Viewport settings', exact: true })
  const settings = viewport.getByRole('region', { name: '3D viewport settings', exact: true })
  const display = settings.getByRole('combobox', { name: 'Viewport display', exact: true })
  const grid = settings.getByRole('checkbox', { name: 'Grid on viewport floor', exact: true })
  const quick = viewport.getByRole('menu', { name: '3D quick menu', exact: true })
  const cameras = viewport.getByRole('region', { name: '3D scene cameras', exact: true })
  const detail = page.getByRole('region', { name: 'Item detail editor', exact: true })
  const undo = detail.getByRole('button', { name: 'Undo', exact: true })

  await preferences.click()
  await expect(display).toHaveValue('material')
  await grid.uncheck()
  await page.keyboard.press('Escape')
  await host.press('z')
  const undoWasEnabled = await undo.isEnabled()
  const coverage = () => canvas.evaluate(element => {
    const ctx = element.getContext('2d')
    const { data } = ctx.getImageData(0, 0, element.width, element.height)
    let sample = 0
    for (let i = 3; i < data.length; i += 16) if (data[i]) sample++
    return sample
  })
  const changeDisplay = async key => {
    await preferences.click()
    await display.selectOption(key)
    await page.keyboard.press('Escape')
    await expect(viewport).toHaveAttribute('data-viewport-display', key)
  }
  await changeDisplay('shaded')
  await expect.poll(coverage).toBeGreaterThan(1000)
  const filled = await coverage()
  await changeDisplay('edged-faces')
  await expect.poll(coverage).toBeGreaterThan(filled * .5)
  await page.screenshot({ path: join(directory, 'viewport-edged-faces.png') })
  await changeDisplay('wireframe')
  await expect.poll(coverage).toBeLessThan(filled * .5)
  assert.ok(await coverage() > 0)
  await page.screenshot({ path: join(directory, 'viewport-wireframe.png') })
  await changeDisplay('realtime')
  await expect.poll(coverage).toBeGreaterThan(filled * .5)
  await expect(viewport.getByLabel('Visible grid spacing')).toHaveCount(0)
  await expect(viewport.getByRole('combobox', { name: 'Modeling mode' })).toBeDisabled()
  await changeDisplay('material')
  assert.equal(await undo.isEnabled(), undoWasEnabled)
  await preferences.click()
  await grid.check()
  await page.keyboard.press('Escape')

  const bounds = await canvas.boundingBox()
  await page.mouse.move(bounds.x + 5, bounds.y + bounds.height - 5)
  await host.press('Space')
  await expect(quick).toHaveAttribute('data-radial', 'true')
  const menu = await quick.boundingBox()
  assert.ok(menu.x >= bounds.x && menu.y >= bounds.y && menu.x + menu.width <= bounds.x + bounds.width
    && menu.y + menu.height <= bounds.y + bounds.height)
  await expect(quick.getByRole('menuitem', { name: 'Add object…' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(quick.getByRole('menuitem', { name: 'Scene cameras' })).toBeFocused()
  await page.screenshot({ path: join(directory, 'viewport-quick-menu.png') })
  await page.keyboard.press('Escape')
  await expect(quick).toHaveCount(0)
  await expect(host).toBeFocused()

  await page.mouse.move(bounds.x, 22)
  await host.press('Space')
  const centered = await quick.boundingBox()
  assert.ok(Math.abs(centered.x + centered.width / 2 - bounds.x - bounds.width / 2) <= 2)
  await quick.getByRole('menuitem', { name: 'Edit Mesh', exact: true }).click()
  await expect(viewport.getByRole('combobox', { name: 'Modeling mode' })).toHaveValue('mesh')
  await host.press('Space')
  await quick.getByRole('menuitem', { name: 'Object Mode', exact: true }).click()
  await expect(viewport.getByRole('combobox', { name: 'Modeling mode' })).toHaveValue('object')

  await host.press('Space')
  await quick.getByRole('menuitem', { name: 'Assign material…', exact: true }).click()
  const material = viewport.getByRole('dialog', { name: 'Assign material…', exact: true })
  await expect(material.getByRole('button', { name: 'New material', exact: true })).toBeVisible()
  await material.getByRole('button', { name: 'Open Material Editor…', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Material Slots', exact: true })).toBeVisible()
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  await workspace.getByRole('button', { name: 'Modeling', exact: true }).click()
  await host.press('Space')
  await quick.getByRole('menuitem', { name: 'Render…', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Chorono Render settings' })).toBeVisible()
  await workspace.getByRole('button', { name: 'Modeling', exact: true }).click()

  await host.press('c')
  await expect(cameras.getByText('No scene cameras')).toBeVisible()
  await page.keyboard.press('Escape')
  await host.press('Space')
  await quick.getByRole('menuitem', { name: 'Add object…', exact: true }).click()
  const add = viewport.getByRole('dialog', { name: 'Add object…', exact: true })
  await expect(add.getByRole('button', { name: 'Add sphere', exact: true })).toBeVisible()
  await expect(viewport.getByRole('region', { name: 'Add 3D object', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(quick.getByRole('menuitem', { name: 'Add object…' })).toBeFocused()
  await quick.getByRole('menuitem', { name: 'Add object…', exact: true }).click()
  await add.getByRole('button', { name: 'Add camera', exact: true }).click()
  await add.getByRole('button', { name: 'perspective', exact: true }).click()
  await host.press('Space')
  await quick.getByRole('menuitem', { name: 'Scene cameras', exact: true }).click()
  await viewport.getByRole('dialog', { name: 'Scene cameras', exact: true }).getByRole('button', { name: 'Camera 1', exact: true }).click()
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Camera 1')
  await preferences.click()
  await settings.getByRole('button', { name: 'Scene cameras · C', exact: true }).click()
  await cameras.getByRole('button', { name: 'Return to inspection view', exact: true }).click()
  await undo.click()
  await expect(page.getByRole('treeitem', { name: 'Camera 1', exact: true })).toHaveCount(0)
  await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
}

/** Drag regions through the normal Select tools in every mesh component mode. */
async function exerciseComponentRegions(page, viewport, canvas) {
  const tools = viewport.getByRole('group', { name: '3D selection region' })
  const selection = page.getByRole('region', { name: 'Mesh selection', exact: true })
  const bounds = await canvas.boundingBox()
  const drag = async points => {
    const move = ([x, y]) => page.mouse.move(bounds.x + bounds.width * x, bounds.y + bounds.height * y)
    await move(points[0])
    await page.mouse.down()
    for (const point of points.slice(1)) await move(point)
    await page.mouse.up()
  }
  const square = [[.06, .92], [.94, .14]]
  const circle = [[.5, .5], [.92, .90]]
  const lasso = [[.14, .24], [.84, .24], [.84, .84], [.14, .84], [.14, .24]]
  for (const [key, shape, points, result] of [
    ['1', 'Square', square, /^[1-9]\d* vertices selected$/],
    ['2', 'Circle', circle, /^[1-9]\d* edges selected$/],
    ['3', 'Lasso', lasso, /^[1-9]\d* faces selected$/],
    ['4', 'Square', square, /^[1-9]\d* border edges selected$/],
    ['5', 'Lasso', lasso, /^[1-9]\d* elements? selected$/],
  ]) {
    await canvas.locator('..').press(key)
    await tools.getByRole('button', { name: shape, exact: true }).click()
    await drag(points)
    await expect(selection.getByText(result)).toBeVisible()
    if (key === '1') {
      await page.keyboard.down('Alt')
      try { await drag(points) } finally { await page.keyboard.up('Alt') }
      await expect(selection.getByText('0 vertices selected', { exact: true })).toBeVisible()
    }
  }
}

/** Exercise the actual viewport context menus and restore the source before
 * the existing Inset modifier test. The fixture is an open one-face Plane. */
async function exerciseMeshContextMenu(application, page) {
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = viewport.locator('canvas')
  const inspector = page.getByRole('region', { name: 'Mesh selection', exact: true })
  const component = inspector.getByRole('group', { name: 'Component type', exact: true })
  const viewportModes = viewport.getByRole('group', { name: 'Mesh components', exact: true })
  const menu = page.getByRole('menu')
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const { width, height } = await canvas.boundingBox()
  // The selected object's transform gizmo occupies the center of the viewport.
  await canvas.click({ button: 'right', position: { x: width * 0.52, y: height * 0.54 } })
  const viewMenu = menu.getByRole('menuitem', { name: 'View', exact: true })
  await viewMenu.press('ArrowRight')
  await expect(menu.getByRole('menuitem', { name: /^Frame selection/ })).toBeFocused()
  await page.screenshot({ path: join(directory, 'mesh-view-context.png') })
  await menu.getByRole('menuitem', { name: /^Top View/ }).click()
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Top')
  await page.keyboard.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Reference Clone', exact: true }).click()
  const reference = page.getByRole('treeitem', { name: 'Plane Reference', exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  await expect(reference).toBeVisible()
  await expect(page.getByText('Reference of Plane', { exact: true })).toBeVisible()
  await undo.click()
  await expect(reference).toHaveCount(0)
  await page.getByRole('treeitem', { name: 'Plane', exact: true }).click()
  await canvas.locator('..').press('Shift+F10')
  const arrayWindow = await openPanelWindow(application, () => menu.getByRole('menuitem', { name: 'Array…', exact: true }).click())
  const array = arrayWindow.getByRole('region', { name: 'Object Array', exact: true }).last()
  await array.getByLabel('Pattern', { exact: true }).selectOption('grid')
  await expect(array.getByRole('status')).toHaveText('3 new objects · 16 object limit')
  await expect(array.getByRole('button', { name: 'Apply Array', exact: true })).toBeEnabled()
  await finishPanelWindow(arrayWindow, page, () => array.getByRole('button', { name: 'Cancel Array', exact: true }).click())
  await chooseCommand(page, 'Tools', 'Enable 3D Snap')
  const snap = page.getByRole('toolbar', { name: '3D modeling tools' }).getByRole('button', { name: 'Snap On', exact: true })
  await expect(snap).toBeVisible()
  const snapWindow = await openPanelWindow(application, () => chooseCommand(page, 'Tools', '3D Snap Settings…'))
  const snapEnabled = snapWindow.getByRole('checkbox', { name: 'Enable 3D Snap', exact: true })
  await expect(snapEnabled).toBeFocused()
  await expect(snapEnabled).toBeChecked()
  await dockWindow(snapWindow, page)
  await expect(page.getByRole('checkbox', { name: 'Enable 3D Snap', exact: true })).toBeChecked()
  await chooseCommand(page, 'Window', 'Hide 3D Snap Settings')
  const lineWindow = await openPanelWindow(application, () => chooseCommand(page, 'Tools', 'Line Clone…'))
  const line = lineWindow.getByRole('region', { name: 'Line Clone', exact: true }).last()
  await expect(line.getByRole('textbox', { name: 'Number of clones', exact: true })).toHaveValue('2')
  await expect(line.getByRole('button', { name: 'Apply Line Clone', exact: true })).toBeEnabled()
  await line.getByRole('button', { name: 'Draw span', exact: true }).click()
  await line.press('Escape')
  await expect(line.getByRole('button', { name: 'Draw span', exact: true })).toBeEnabled()
  await lineWindow.screenshot({ path: join(directory, 'line-clone-tools.png') })
  await finishPanelWindow(lineWindow, page, () => line.getByRole('button', { name: 'Cancel Line Clone', exact: true }).click())
  await canvas.locator('..').press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Edit Mesh', exact: true }).click()
  await expect(component.getByRole('button', { name: 'Vertex', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await viewportModes.getByRole('button', { name: 'Border', exact: true }).click()
  await expect(component.getByRole('button', { name: 'Border', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await component.getByRole('button', { name: 'Element', exact: true }).click()
  await expect(viewportModes.getByRole('button', { name: 'Element', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const axis = name => viewport.getByRole('button', { name: `move ${name} axis`, exact: true })
  for (const [key, value, action] of [
    ['1', 'Vertex', /^Target Weld$/],
    ['2', 'Edge', /^Dissolve edge$/],
    ['3', 'Face', /^Extrude face$/],
    ['4', 'Border', /^Select all border edges/],
    ['5', 'Element', /^Select all elements/],
  ]) {
    await canvas.locator('..').press(key)
    await expect(component.getByRole('button', { name: value, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(viewportModes.getByRole('button', { name: value, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(inspector.getByRole('region', { name: `${value} tools`, exact: true }).getByRole('button', { name: action })).toBeVisible()
    await page.keyboard.press('Shift+F10')
    await expect(menu.getByRole('menuitem', { name: action })).toBeVisible()
    await page.keyboard.press('Escape')
    await canvas.locator('..').press('Control+a')
    await expect(axis('X')).toBeVisible()
    await expect(axis('Y')).toBeVisible()
    await expect(axis('Z')).toBeVisible()
  }
  await exerciseComponentRegions(page, viewport, canvas)
  await canvas.locator('..').press('3')
  await expect(component.getByRole('button', { name: 'Face', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const selectionHelp = inspector.getByRole('link', { name: /^Help: 3D mesh component selection/ })
  await expect(selectionHelp).toBeVisible()
  const selectionUrl = new URL(await selectionHelp.getAttribute('href'))
  assert.equal(selectionUrl.pathname, '/docs/editor/3d/modeling')
  assert.equal(selectionUrl.hash, '#select-mesh-components')
  assert.equal(selectionUrl.searchParams.get('utm_source'), 'chorono_editor')
  await selectionHelp.focus()
  await expect(selectionHelp).toBeFocused()
  const frontOnly = inspector.getByRole('checkbox', { name: 'Ignore Backfacing', exact: true })
  const through = inspector.getByRole('checkbox', { name: 'X-Ray selection', exact: true })
  await frontOnly.check()
  await through.check()
  await expect(frontOnly).toBeChecked()
  await through.uncheck()
  await canvas.click({ button: 'right' })
  await expect(menu.getByRole('menuitem', { name: 'Inset face', exact: true })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(inspector.getByRole('button', { name: 'Grow Selection', exact: true })).toBeEnabled()
  await chooseCommand(page, 'Edit', 'Grow Selection')
  await expect(inspector.getByText('5 faces selected', { exact: true })).toBeVisible()
  await chooseCommand(page, 'Edit', 'Clear Selection')
  await canvas.click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Shrink Selection', exact: true }).click()
  await expect(inspector.getByText('0 faces selected', { exact: true })).toBeVisible()
  await expect(undo).toBeDisabled()
  await canvas.click()
  await chooseCommand(page, 'Edit', 'Invert Selection')
  await expect(inspector.getByText('4 faces selected', { exact: true })).toBeVisible()
  await chooseCommand(page, 'Edit', 'Invert Selection')
  await expect(inspector.getByText('1 face selected', { exact: true })).toBeVisible()
  const faceAngle = inspector.getByRole('textbox', { name: 'Face angle (°)', exact: true })
  await faceAngle.fill('0')
  await faceAngle.press('Tab')
  await inspector.getByRole('button', { name: 'Select Faces by Angle', exact: true }).click()
  await expect(inspector.getByText('5 faces selected', { exact: true })).toBeVisible()
  await canvas.locator('..').press('1')
  await expect(component.getByRole('button', { name: 'Vertex', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await inspector.getByRole('button', { name: 'Select all vertices', exact: true }).click()
  await inspector.getByRole('combobox', { name: 'Vertex match' }).selectOption('all')
  await inspector.getByRole('button', { name: 'Select Faces by Vertex', exact: true }).click()
  await expect(component.getByRole('button', { name: 'Face', exact: true })).toBeFocused()
  await expect(inspector.getByText('5 faces selected', { exact: true })).toBeVisible()
  await expect(undo).toBeDisabled()
  await frontOnly.uncheck()
  await chooseCommand(page, 'Edit', 'Clear Selection')
  await canvas.click({ button: 'right' })
  await page.screenshot({ path: join(directory, 'mesh-face-context.png') })
  await menu.getByRole('menuitem', { name: 'Extrude face', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Commit Extrude', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Commit Extrude', exact: true })).toHaveCount(0)
  await inspector.getByRole('button', { name: 'Select Linked', exact: true }).click()
  await expect(inspector.getByText('1 element selected', { exact: true })).toBeVisible()
  await expect(inspector.getByLabel('Selected component properties')).toHaveText('5 faces in connected element')
  await expect(undo).toBeDisabled()
  await page.screenshot({ path: join(directory, 'mesh-element-tools.png') })
  await axis('X').press('ArrowRight')
  await expect(undo).toBeEnabled()
  await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
  await expect(page.getByText(/^Move vertices \d+ · \d+ affected$/)).toBeVisible()
  await page.getByRole('tab', { name: 'Edit Mesh', exact: true }).click()
  await undo.click()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await undo.click()
  await page.getByRole('button', { name: 'Exit Edit Mode', exact: true }).click()
  await expect(undo).toBeDisabled()
}

/** A detached panel retains live scene state and owner-document input. */
async function exerciseNativeModelPanels(application, page) {
  const [inspector] = await Promise.all([
    application.waitForEvent('window'),
    page.getByRole('button', { name: 'Open Inspector in Window', exact: true }).click(),
  ])
  await expect(inspector.getByRole('region', { name: 'Primitive properties', exact: true })).toBeVisible()
  assert.equal(await inspector.evaluate(() => typeof require), 'undefined')
  const native = await application.browserWindow(inspector)
  assert.equal(await native.evaluate(win => win.isMovable()), true)
  await dockWindow(inspector, page)
  await expect(page.getByRole('region', { name: 'Primitive properties', exact: true })).toBeVisible()

  const [viewport] = await Promise.all([
    application.waitForEvent('window'),
    chooseCommand(page, 'Window', 'Open 3D Viewport in Window'),
  ])
  const canvas = viewport.locator('#model-detail-canvas')
  await canvas.waitFor()
  await canvas.locator('..').press('t')
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Top')
  await canvas.locator('..').press('Shift+F10')
  await expect(viewport.getByRole('menuitem', { name: 'Edit Mesh', exact: true })).toBeEnabled()
  await viewport.keyboard.press('Escape')
  await dockWindow(viewport, page)
  await expect(page.getByRole('region', { name: '3D viewport 1', exact: true })).toBeVisible()
}

/** Wait for the native window before invoking the tool or Window command. */
async function openPanelWindow(application, open) {
  const [child] = await Promise.all([application.waitForEvent('window'), open()])
  return child
}

/** A successful command can close its own window before Playwright responds. */
async function finishPanelWindow(child, parent, finish) {
  await Promise.all([child.waitForEvent('close'), finish().catch(error => {
    if (!child.isClosed() || !error.message.includes('Target page, context or browser has been closed')) throw error
  })])
  await parent.bringToFront()
}

/** Redock a child using the same control exposed to the user. */
async function dockWindow(child, parent) {
  await finishPanelWindow(child, parent, () => child.getByRole('button', { name: 'Dock panel', exact: true }).click())
}

/** Create and paint a texture from its own editor mode, then assert the
 * portable asset contains the editable recipe with no new composition layer. */
async function exerciseTextureEdit(application, page, expectedLayers) {
  const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  await modes.getByRole('button', { name: 'Image Editor', exact: true }).click()
  const home = page.getByRole('region', { name: 'Image Editor', exact: true })
  const setup = page.getByRole('region', { name: 'New image', exact: true })
  await home.getByRole('button', { name: 'New image', exact: true }).click()
  await setup.getByRole('textbox', { name: 'Document name', exact: true }).fill('Mode test texture')
  await setup.getByRole('button', { name: 'Create image', exact: true }).click()
  const painting = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const name = painting.getByRole('textbox', { name: 'Image document name', exact: true })
  assert.equal(await name.inputValue(), 'Mode test texture')
  const canvas = painting.locator('canvas[aria-label="Image painting canvas"]')
  await canvas.click()
  await page.screenshot({ path: join(directory, 'texture-edit.png') })
  await painting.getByRole('button', { name: 'Save as Asset', exact: true }).click()
  await expect(page.getByText('Saved to project assets.', { exact: true })).toBeVisible()
  const saved = await saveProject(application, page, join(directory, 'texture-edit-saved.chorono.json'))
  const asset = saved.assets.find(item => item.name === 'Mode test texture')
  assert.ok(asset?.editableImage)
  assert.equal(saved.layers.length, expectedLayers)
  await home.getByText('Mode test texture', { exact: true }).waitFor()
}

/** Bound cleanup even if startup fails before a BrowserWindow and a native
 * error dialog blocks quit. Only this test's own child process may be killed. */
async function stopTestApplication(application) {
  if (!application) return
  let timer
  try {
    await Promise.race([application.close().catch(() => {}), new Promise(resolve => {
      timer = setTimeout(() => { application.process().kill('SIGKILL'); resolve() }, 5000)
    })])
  } finally { clearTimeout(timer) }
}

/** Open a unit box with two UV channels, then use the real Edge Ring and
 * Connect controls. The same connected topology must roundtrip through GLB,
 * the detail draft and its single Undo/Redo. */
async function exerciseEdgeRingConnect(application, page, workspace) {
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Acceptance Edge Ring', exact: true }).click()
  await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await chooseCommand(page, 'Views', 'Front View')
  await viewport.getByRole('button', { name: 'Orthographic view', exact: true }).click()
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const mode = viewport.getByRole('combobox', { name: 'Modeling mode', exact: true })
  const inspector = page.getByRole('region', { name: 'Mesh selection', exact: true })
  const topology = inspector.getByLabel('Mesh topology', { exact: true })
  const enterAndReadTopology = async expected => {
    await mode.selectOption('mesh')
    await inspector.getByText('Topology details', { exact: true }).click()
    await expect(topology).toHaveText(expected)
  }
  await enterAndReadTopology('Vertices8Edges12Faces6')
  await viewport.getByRole('group', { name: 'Mesh components', exact: true }).getByRole('button', { name: 'Edge', exact: true }).click()
  const connect = inspector.getByRole('button', { name: 'Connect edges', exact: true })
  await expect(connect).toBeDisabled()
  const outline = viewport.locator('polygon[stroke="#67e8f955"]').filter({ visible: true }).first()
  const { left, right } = await outline.evaluate(element => {
    const svg = element.ownerSVGElement
    const points = Array.from({ length: element.points.numberOfItems }, (_, index) => element.points.getItem(index))
    const midpoints = points.map((a, i) => {
      const b = points[(i + 1) % points.length], center = svg.createSVGPoint()
      center.x = (a.x + b.x) / 2; center.y = (a.y + b.y) / 2
      return center.matrixTransform(svg.getScreenCTM())
    })
    const left = midpoints.reduce((a, b) => a.x < b.x ? a : b)
    const right = midpoints.reduce((a, b) => a.x > b.x ? a : b)
    return { left: { x: left.x, y: left.y }, right: { x: right.x, y: right.y } }
  })
  await page.mouse.click(left.x, left.y)
  await expect(inspector.getByText('1 edge selected', { exact: true })).toBeVisible()
  await page.keyboard.down('Shift')
  await page.mouse.move(right.x, right.y)
  await expect(viewport.locator('[data-edge-path="ring"]').first()).toHaveAttribute('stroke-dasharray', '5 3')
  await page.mouse.click(right.x, right.y)
  await page.keyboard.up('Shift')
  await expect(inspector.getByText('2 edges selected', { exact: true })).toBeVisible()
  await page.mouse.click(left.x, left.y)
  await expect(inspector.getByText('1 edge selected', { exact: true })).toBeVisible()
  const meshCommands = page.getByRole('toolbar', { name: '3D modeling tools', exact: true }).getByRole('button', { name: 'Mesh Commands', exact: true })
  await meshCommands.click()
  const commands = page.getByRole('menu', { name: 'Mesh Commands actions', exact: true })
  await expect(commands.getByRole('menuitem', { name: 'Connect edges', exact: true })).toBeDisabled()
  await commands.getByRole('menuitem', { name: 'Edge Ring', exact: true }).click()
  await expect(inspector.getByText('4 edges selected', { exact: true })).toBeVisible()
  await expect(connect).toBeEnabled()
  const host = viewport.locator('canvas').locator('..')
  await host.press('Shift+c')
  const preview = inspector.getByRole('group', { name: 'Connect preview actions', exact: true })
  await expect(topology).toHaveText('Vertices12Edges20Faces10')
  const connections = inspector.getByRole('textbox', { name: 'Connections', exact: true })
  await host.press('ArrowUp')
  await expect(connections).toHaveValue('2')
  await expect(topology).toHaveText('Vertices16Edges28Faces14')
  await host.press('ArrowDown')
  await expect(connections).toHaveValue('1')
  await expect(topology).toHaveText('Vertices12Edges20Faces10')
  await page.screenshot({ path: join(directory, 'modeling-edge-ring-preview.png') })
  await preview.getByRole('button', { name: 'Cancel Connect', exact: true }).click()
  await expect(topology).toHaveText('Vertices8Edges12Faces6')
  await host.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Connect edges', exact: true }).click()
  await preview.getByRole('button', { name: 'Commit Connect', exact: true }).click()
  await expect(preview).toHaveCount(0)
  await expect(topology).toHaveText('Vertices12Edges20Faces10')
  const detail = page.getByRole('region', { name: 'Item detail editor', exact: true })
  // A history change replaces the topology and invalidates component IDs.
  await detail.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(mode).toHaveValue('object')
  await enterAndReadTopology('Vertices8Edges12Faces6')
  await detail.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(mode).toHaveValue('object')
  await enterAndReadTopology('Vertices12Edges20Faces10')
  await workspace.getByRole('button', { name: 'Export', exact: true }).click()
  const glb = await saveModelGlb(application, page, join(directory, 'modeling-edge-ring.glb'))
  const primitives = glb.meshes.flatMap(mesh => mesh.primitives)
  assert.ok(primitives.every(primitive => primitive.attributes.TEXCOORD_1 !== undefined))
  assert.equal(primitives.reduce((sum, primitive) => sum + glb.accessors[primitive.indices].count, 0), 60)
  await detail.getByRole('button', { name: 'Apply & return', exact: true }).click()
}

/** Add Bevel through the actual desktop command to an authored Edit Poly
 * box whose three incident quads were warped by one vertex movement. */
async function exerciseWarpedBevel(application, page, workspace) {
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Acceptance Warped Bevel', exact: true }).click()
  await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
  const mode = page.getByRole('combobox', { name: 'Modeling mode', exact: true })
  await mode.selectOption('mesh')
  const components = page.getByRole('group', { name: 'Mesh components', exact: true })
  await components.getByRole('button', { name: 'Element', exact: true }).click()
  await chooseCommand(page, 'Modifiers', 'Bevel')
  await page.getByRole('button', { name: /^Inspect Bevel / }).click()
  const detail = page.getByRole('region', { name: 'Item detail editor', exact: true })
  const width = detail.getByRole('textbox', { name: 'Width (radius) (cm)', exact: true })
  const segments = detail.getByRole('textbox', { name: 'Segments', exact: true })
  await expect(width).toHaveValue('5')
  await width.fill('10'); await width.press('Enter')
  await segments.fill('3'); await segments.press('Enter')
  await detail.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(segments).toHaveValue('1')
  await detail.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(segments).toHaveValue('3')
  await expect(detail.getByText(/nonplanar face|no compatible rolling-ball miter/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await page.screenshot({ path: join(directory, 'modeling-warped-bevel.png') })
  await workspace.getByRole('button', { name: 'Export', exact: true }).click()
  const glb = await saveModelGlb(application, page, join(directory, 'modeling-warped-bevel.glb'))
  const primitives = glb.meshes.flatMap(mesh => mesh.primitives)
  assert.ok(primitives.some(primitive => primitive.attributes.TEXCOORD_1 !== undefined))
  assert.ok(primitives.reduce((count, primitive) => count + glb.accessors[primitive.indices].count, 0) > 250)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
}

/** Exercise real packaged controls in an isolated profile. Reuses the normal
 * smoke download/menu/GLB helpers. No editor internals or source state is
 * injected; input is a generated valid project selected by native UI. Exports,
 * saved JSON, a real composition raster and process cleanup are asserted. */
async function modelingSmoke() {
  await mkdir(directory, { recursive: true })
  const profile = await mkdtemp(join(tmpdir(), 'chorono-modeling-electron-')), report = { version, cases: [], errors: [] }
  let application, origin
  try {
    application = await electron.launch({ executablePath, timeout: 30_000, args: [`--user-data-dir=${profile}`], env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: await smokePort() } })
    const page = await application.firstWindow({ timeout: 30_000 }); page.setDefaultTimeout(15_000)
    page.on('pageerror', e => report.errors.push(e.message))
    assert.equal(await application.evaluate(({ app }) => app.isPackaged), true)
    assert.equal(await application.evaluate(({ app }) => app.getVersion()), version)
    assert.equal(await realpath(await application.evaluate(({ app }) => app.getPath('userData'))), await realpath(profile))
    await page.waitForFunction(() => window.choronoDesktop === true)
    origin = new URL(page.url()).origin; assert.equal((await fetch(origin)).status, 403)
    report.gpu = await application.evaluate(({ app }) => app.getGPUInfo('basic'))
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 1000))
    await page.getByRole('button', { name: 'Open editor', exact: true }).click()
    if (process.argv.includes('--quick-controls')) {
      await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
      await createNamedScene(page, 'Quick controls acceptance')
      const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
      await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
      await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).click()
      await page.getByRole('button', { name: 'Add box', exact: true }).click()
      await finishNumericPrimitive(page)
      await exerciseViewportQuickControls(page)
      await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
      await page.getByRole('button', { name: 'Add camera', exact: true }).click()
      await page.getByRole('button', { name: /^perspective$/i }).click()
      await exerciseSceneCameraLights(page, viewport, process.argv.includes('--screenshot'))
      console.log('Packaged quick menu and camera body/aim drag, inspector and undo verified.')
      return
    }
    const fixtureSource = JSON.parse(await readFile(fixture, 'utf8'))
    const ringFixture = structuredClone(fixtureSource.projectModelScenes.find(scene => scene.name === 'Acceptance Mirror'))
    ringFixture.id = 'acceptance_edge_ring'
    ringFixture.name = 'Acceptance Edge Ring'
    delete ringFixture.model3d.modeling.objects[0].modifierStack
    fixtureSource.projectModelScenes.push(ringFixture)
    const fixturePath = join(profile, 'modeling-with-edge-ring.chorono.json')
    await writeFile(fixturePath, JSON.stringify(fixtureSource))
    await openProject(page, fixturePath)
    const modes = page.getByRole('navigation', { name: 'Editor mode' }), workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
    await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
    await exerciseEdgeRingConnect(application, page, workspace)
    report.edgeRingConnect = true
    console.log('Packaged Edge Ring Connect: four edges, 12/20/10 topology, Cancel, Undo/Redo and two UV channels in GLB passed')
    if (process.argv.includes('--mesh-shortcuts')) {
      await chooseCommand(page, 'Window', 'Settings…')
      const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
      await settings.getByRole('tab', { name: 'Shortcuts', exact: true }).click()
      const shortcut = label => settings.getByRole('term').filter({ hasText: label }).locator('..').getByRole('definition')
      await expect(shortcut('Select Edge Ring or Loop')).toHaveText('Shift + Left click')
      await expect(shortcut('Edit Mesh Border mode')).toHaveText('4')
      await settings.getByRole('button', { name: 'Close', exact: true }).click()
      console.log('Packaged Shortcuts settings: contextual 3D pointer gesture and 2D Mesh edit keys visible.')
      return
    }
    await exerciseWarpedBevel(application, page, workspace)
    report.warpedBevel = true
    console.log('Packaged Bevel after Edit Poly vertex move: add, width, segments, Undo/Redo and GLB passed')
    for (const [name, label, value] of cases) {
      await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: `Acceptance ${name}`, exact: true }).click()
      const object = name === 'Shell' || name === 'Inset' ? 'Plane' : 'Box'
      await page.getByRole('treeitem', { name: object, exact: true }).click()
      if (name === 'Mirror') {
        await page.getByRole('button', { name: 'Object Tools', exact: true }).click()
        await page.getByRole('menuitem', { name: 'Clone', exact: true }).click()
        await page.getByRole('treeitem', { name: 'Box Copy', exact: true }).waitFor()
        await page.getByRole('button', { name: 'Undo', exact: true }).click()
        await page.getByRole('treeitem', { name: 'Box Copy', exact: true }).waitFor({ state: 'hidden' })
        await page.getByRole('button', { name: 'Redo', exact: true }).click()
        await page.getByRole('treeitem', { name: 'Box Copy', exact: true }).waitFor()
        await page.getByRole('button', { name: 'Undo', exact: true }).click()
        await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
        await exerciseViewportShortcuts(page, fixtureSource.projectModelScenes.find(scene => scene.name === 'Acceptance Mirror').id)
        report.viewportShortcuts = true
        console.log('Packaged viewport shortcuts: four views, orbit/pan, Dolly, frame and camera toggles passed')
        await exerciseObjectMirror(application, page)
        report.objectMirror = true
        console.log('Packaged Object Mirror: three axes, preview, Cancel, Apply and Undo/Redo passed')
        await exerciseViewportQuickControls(page)
        report.viewportQuickControls = true
        console.log('Packaged quick menu: bounded placement, edit/material/render routing, scene cameras and five viewport displays passed')
        await exerciseNativeModelPanels(application, page)
        report.detachedPanels = true
        console.log('Packaged Inspector and 3D Viewport: detached input and docking passed')
        await exerciseDesktopModelMenus(application, page)
        report.modelMenuRoutes = true
        console.log('Packaged 3D menus: pinned Edit actions, left/right/bottom Toolbox, compact tabs and modifier Undo passed')
      }
      if (name === 'Inset') {
        await exerciseMeshContextMenu(application, page)
        report.meshContextMenu = true
        report.componentGizmos = true
        report.componentRegions = true
        console.log('Packaged 3D tools: scene menus, five component gizmos, region selection and component Undo/Redo passed')
      }
      await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
      if (name === 'Array') {
        const stack = page.getByRole('region', { name: 'Modifier stack', exact: true })
        const count = stack.getByRole('textbox', { name: 'Count (includes source)', exact: true })
        const initial = await count.inputValue()
        for (const [draft, bounded, direction] of [['-133', '1', 'Decrease'], ['129', '128', 'Increase']]) {
          await count.fill(draft)
          await count.press('Tab')
          await expect(count).toHaveValue(bounded)
          await expect(stack.getByRole('button', { name: direction + ' Count (includes source)', exact: true })).toBeDisabled()
          await expect(stack.getByText(/Array requires count/)).toHaveCount(0)
          await stack.getByRole('button', { name: 'Cancel modifier', exact: true }).click()
          await expect(count).toHaveValue(initial)
        }
        const toolsArray = await openPanelWindow(application, () => chooseCommand(page, 'Tools', 'Array…'))
        const objectArray = toolsArray.getByRole('region', { name: 'Object Array', exact: true }).last()
        const objectCount = objectArray.getByRole('textbox', { name: 'Count (includes source)', exact: true })
        await objectCount.fill('129')
        await objectCount.press('Tab')
        await expect(objectCount).toHaveValue('16')
        await expect(objectArray.getByRole('button', { name: 'Increase Count (includes source)', exact: true })).toBeDisabled()
        await objectArray.getByRole('combobox', { name: 'Pattern', exact: true }).selectOption('grid')
        const columns = objectArray.getByRole('textbox', { name: 'Columns · X', exact: true })
        const levels = objectArray.getByRole('textbox', { name: 'Levels · Y', exact: true })
        await columns.fill('99')
        await columns.press('Tab')
        await expect(columns).toHaveValue('8')
        await expect(levels).toHaveValue('1')
        await expect(objectArray.getByRole('button', { name: 'Increase Levels · Y', exact: true })).toBeDisabled()
        await expect(objectArray.getByRole('status')).toHaveText('15 new objects · 16 object limit')
        await expect(objectArray.getByRole('alert')).toHaveCount(0)
        await finishPanelWindow(toolsArray, page, () => objectArray.getByRole('button', { name: 'Cancel Array', exact: true }).click())
        report.arrayCountBounds = true
        console.log('Packaged Array counts: mesh 1–128, object 1–16, grid axis limits and Cancel passed')

        const menuArray = await openPanelWindow(application, () => chooseCommand(page, 'Modifiers', 'Array Objects…'))
        await finishPanelWindow(menuArray, page, () => menuArray.getByRole('button', { name: 'Cancel Array', exact: true }).click())
        const stackArray = await openPanelWindow(application, () =>
          stack.getByRole('combobox', { name: 'Add modifier', exact: true }).selectOption({ label: 'Array Objects…' }))
        const stackArrayCount = stackArray.getByRole('textbox', { name: 'Count (includes source)', exact: true })
        await expect(stackArrayCount).toBeVisible()
        await expect(stack.getByRole('button', { name: /^Inspect Array / })).toHaveCount(1)
        await stackArrayCount.fill('2')
        await stackArrayCount.press('Tab')
        await finishPanelWindow(stackArray, page, () => stackArray.getByRole('button', { name: 'Apply Array', exact: true }).click())
        const copy = page.getByRole('treeitem', { name: 'Box Array 2', exact: true })
        await expect(copy).toBeVisible()
        await page.getByRole('button', { name: 'Undo', exact: true }).click()
        await expect(copy).toHaveCount(0)
        await page.getByRole('button', { name: 'Redo', exact: true }).click()
        await expect(copy).toBeVisible()
        await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
        await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
        await expect(stack.getByRole('button', { name: /^Inspect Array / })).toHaveCount(1)
        report.objectArrayEntry = true
        console.log('Packaged Array Object Mode: both modifier entries, separate copy and Undo/Redo passed')
      }
      if (name === 'Skin') {
        await page.getByRole('combobox', { name: 'Native active bone', exact: true }).selectOption('bone_tip')
        await expect(page.getByRole('textbox', { name: 'Native bone name', exact: true })).toHaveValue('Tip')
        await page.getByRole('combobox', { name: 'Skin task', exact: true }).selectOption('pose')
        const source = fixtureSource.projectModelScenes.find(s => s.name === 'Acceptance Skin').model3d.modeling.objects[0].modifierStack.modifiers.at(-1).settings.source
        const z = source.bones.find(b => b.id === 'bone_tip').poseDelta.rotation.z
        await expect.poll(async () => Number(await page.getByRole('textbox', { name: label, exact: true }).inputValue())).toBeCloseTo(z, 4)
      }
      const field = page.getByRole('textbox', { name: label, exact: true }), before = await field.inputValue()
      await field.fill(String(value)); await field.press('Enter')
      await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(field).toHaveValue(before)
      await page.getByRole('button', { name: 'Redo', exact: true }).click(); await expect(field).toHaveValue(String(value))
      await page.getByRole('button', { name: 'Frame selection', exact: true }).click()
      await page.screenshot({ path: join(directory, `modeling-${name.toLowerCase()}.png`) })
      await workspace.getByRole('button', { name: 'Export', exact: true }).click()
      const glb = await saveModelGlb(application, page, join(directory, `modeling-${name.toLowerCase()}.glb`))
      const primitives = glb.meshes.flatMap(mesh => mesh.primitives)
      assert.ok(primitives.length); assert.ok(primitives.some(p => p.attributes.TEXCOORD_1 !== undefined))
      assert.ok(glb.accessors.every(a => !a.min || [...a.min, ...a.max].every(Number.isFinite)))
      if (name === 'Array') assert.equal(glb.nodes.filter(node => /^Box[ _]Array[ _]2$/.test(node.name ?? '') && node.mesh !== undefined).length, 1)
      if (name === 'Mirror') assert.equal(glb.nodes.filter(node => /^Box[ _]Mirror[ _][XYZ]$/.test(node.name ?? '') && node.mesh !== undefined).length, 3)
      if (name === 'Subdivision') assert.ok(primitives.reduce((n, p) => n+glb.accessors[p.indices].count, 0) > 24*6)
      if (name === 'Skin') assert.equal(glb.skins, undefined)
      await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
      report.cases.push({ name, numericUndoRedo: true, uvChannels: 2, glbPrimitives: primitives.length, saved: true })
      console.log(`Packaged ${name}: Undo/Redo, UV/material GLB passed`)
    }
    const savedPath = join(directory, 'modeling-saved.chorono.json'), saved = await saveProject(application, page, savedPath)
    assert.equal(saved.projectModelScenes.length, fixtureSource.projectModelScenes.length)
    const ring = saved.projectModelScenes.find(s => s.name === 'Acceptance Edge Ring').model3d.modeling.objects[0]
    const connect = ring.editPoly?.operations.at(-1) ?? ring.modifierStack.modifiers.at(-1).settings.source.operations.at(-1)
    assert.equal(connect.kind, 'connect-edges')
    assert.equal(connect.selectionIds.length, 4)
    const warped = saved.projectModelScenes.find(s => s.name === 'Acceptance Warped Bevel').model3d.modeling.objects[0].modifierStack.modifiers
    assert.equal(warped[0].type, 'editPoly')
    assert.deepEqual(warped.at(-1).settings, { width: .1, segments: 3 })
    const [mirrorSource, ...mirrors] = saved.projectModelScenes.find(s => s.name === 'Acceptance Mirror').model3d.modeling.objects
    assert.equal(mirrors.length, 3)
    for (const [i, axis] of ['x', 'y', 'z'].entries()) {
      assert.ok(mirrors[i].editableMesh)
      assert.equal(mirrors[i].modifierStack, undefined)
      assert.ok(Math.abs(mirrors[i].position[axis] - (2.8 - mirrorSource.position[axis])) < 1e-8)
    }
    const [arraySource, arrayCopy] = saved.projectModelScenes.find(s => s.name === 'Acceptance Array').model3d.modeling.objects
    assert.notEqual(arraySource.id, arrayCopy.id)
    assert.equal(arrayCopy.name, 'Box Array 2')
    assert.equal(arrayCopy.position.x - arraySource.position.x, 2)
    assert.equal(arraySource.modifierStack.modifiers.filter(modifier => modifier.type === 'array').length, 1)
    const skin = saved.projectModelScenes.find(s => s.name === 'Acceptance Skin').model3d.modeling.objects[0].modifierStack.modifiers.at(-1).settings.source
    assert.equal(skin.bones.find(b => b.id === 'bone_tip').poseDelta.rotation.z, 20); assert.equal(skin.morphs[0].id, 'corrective_test')
    await chooseCommand(page, 'Edit', 'Undo'); const undone = await saveProject(application, page, join(profile, 'undone.json'))
    assert.equal(undone.projectModelScenes.find(s => s.name === 'Acceptance Subdivision').model3d.modeling.objects[0].modifierStack.modifiers.at(-1).settings.renderLevels, 2)
    await chooseCommand(page, 'Edit', 'Redo'); await saveProject(application, page, savedPath)
    await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
    await openProject(page, savedPath)
    await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
    const scenes = page.getByRole('list', { name: 'Project 3D scenes' })
    await scenes.getByRole('button', { name: 'Acceptance Edge Ring', exact: true }).click()
    await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
    await page.getByRole('combobox', { name: 'Modeling mode', exact: true }).selectOption('mesh')
    const reloaded = page.getByRole('region', { name: 'Mesh selection', exact: true })
    await reloaded.getByText('Topology details', { exact: true }).click()
    await expect(reloaded.getByLabel('Mesh topology', { exact: true })).toHaveText('Vertices12Edges20Faces10')
    await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    await scenes.getByRole('button', { name: 'Acceptance Warped Bevel', exact: true }).click()
    await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
    await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
    await page.getByRole('button', { name: /^Inspect Bevel / }).click()
    await expect(page.getByRole('textbox', { name: 'Width (radius) (cm)', exact: true })).toHaveValue('10')
    await expect(page.getByRole('textbox', { name: 'Segments', exact: true })).toHaveValue('3')
    await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Acceptance Mirror', exact: true }).click()
    await expect(page.getByRole('treeitem', { name: /^Box Mirror [XYZ]$/ })).toHaveCount(3)
    await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Acceptance Array', exact: true }).click()
    await expect(page.getByRole('treeitem', { name: 'Box Array 2', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Acceptance Subdivision', exact: true }).click()
    await page.getByRole('treeitem', { name: 'Box', exact: true }).click(); await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Render Levels', exact: true })).toHaveValue('3')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await exerciseTextureEdit(application, page, saved.layers.length)
    report.textureEdit = true
    console.log('Packaged Texture Edit: painted editable project asset passed')
    await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
    await openGraphicsCanvas(page)
    await chooseCommand(page, 'File', 'Render…')
    const dialog = page.getByRole('dialog', { name: 'Render Settings' })
    await dialog.getByText('Current frame', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Preview final', exact: true }).click()
    const image = dialog.getByRole('img', { name: 'Final output frame', exact: true }); await image.waitFor()
    const png = await image.evaluate(async img => {
      await img.decode(); const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
      const context = canvas.getContext('2d'); context.drawImage(img, 0, 0)
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data; let occupied = 0
      for (let i = 0; i < data.length; i += 4) if (data[i+3] > 0 && Math.min(data[i], data[i+1], data[i+2]) < 230) occupied++
      return { url: canvas.toDataURL(), width: canvas.width, height: canvas.height, occupied }
    })
    assert.ok(png.occupied > 300); await writeFile(join(directory, 'modeling-composite.png'), Buffer.from(png.url.split(',')[1], 'base64'))
    report.raster = { width: png.width, height: png.height, occupiedPixels: png.occupied }
    await page.screenshot({ path: join(directory, 'modeling-render-preview.png') })
    assert.deepEqual(report.errors, []); await application.close(); application = undefined
    await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) })); report.loopbackStopped = true
    await writeFile(join(directory, 'modeling-smoke.json'), JSON.stringify(report, null, 2)+'\n')
  } catch (error) {
    if (application) { const page = await application.firstWindow({ timeout: 1500 }).catch(() => null); await page?.screenshot({ path: join(directory, 'modeling-failure.png'), timeout: 1500 }).catch(() => {}) }
    throw error
  } finally { await stopTestApplication(application); await rm(profile, { recursive: true, force: true }) }
}

await modelingSmoke()
