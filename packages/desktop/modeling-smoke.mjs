import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'
import { expect } from 'playwright/test'
import { chooseCommand, saveProject, saveModelGlb, smokePort } from './smoke.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const directory = resolve(process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? join(root, 'build/desktop'))
const fixture = resolve(process.argv[2] ?? join(root, 'test-results/modeling/modeling.chorono.json'))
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
  const tools = navigation.getByRole('group', { name: '3D modeling tools' })
  const navUv = navigation.getByRole('button', { name: 'UV', exact: true })
  await modeling.focus()
  await page.keyboard.press('Tab')
  await expect(tools.getByRole('button', { name: 'Object Tools', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(tools.getByRole('button', { name: 'Snap Off', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(navUv).toBeFocused()
  const modeEnd = await modeling.boundingBox(), toolbox = await tools.boundingBox(), uvStart = await navUv.boundingBox()
  assert.ok(modeEnd.x + modeEnd.width < toolbox.x && toolbox.x + toolbox.width < uvStart.x)

  await chooseCommand(page, 'Rendering', 'Material Editor')
  await expect(navigation.getByRole('button', { name: 'Material', exact: true })).toHaveAttribute('aria-current', 'page')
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
  await expect(stack.getByRole('button', { name: /^Inspect XForm / })).toBeVisible()
  await chooseCommand(page, 'Edit', 'Undo')
  await expect(stack.getByRole('button', { name: /^Inspect XForm / })).toHaveCount(0)
  await stack.getByRole('button', { name: /^Inspect Mirror / }).waitFor()
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await chooseCommand(page, 'Create', 'Box')
  await expect(viewport.locator('canvas')).toHaveCSS('cursor', 'crosshair')
  await page.keyboard.press('Escape')
  await expect(viewport.locator('canvas')).not.toHaveCSS('cursor', 'crosshair')
  await chooseCommand(page, 'Views', 'Top View')
  await expect(viewport.getByLabel('Current viewport view')).toHaveText('Top')
  const help = navigation.getByRole('link', { name: /^Help: 3D/ })
  await expect(help).toBeVisible()
  assert.equal(new URL(await help.getAttribute('href')).pathname, '/docs/editor/3d/modeling')
  await chooseCommand(page, 'Tools', 'Lasso Selection')
  await expect(viewport.getByRole('button', { name: 'Lasso', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await chooseCommand(page, 'Tools', 'Rectangular Selection')

  const resize = width => application.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setContentSize(value, 1000), width)
  await resize(820)
  const chooser = navigation.getByRole('combobox', { name: '3D workspace' })
  await expect(chooser).toBeVisible()
  await chooseCommand(page, 'Rendering', 'Material Editor')
  await expect(chooser).toHaveValue('material')
  await expect(page.getByRole('region', { name: 'Material graph', exact: true })).toBeVisible()
  await chooser.selectOption('modeling')
  await tools.getByRole('button', { name: 'Snap Off', exact: true }).click()
  const snap = page.getByRole('group', { name: '3D Snap', exact: true })
  const bounds = await snap.boundingBox()
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= await page.evaluate(() => innerWidth))
  await page.screenshot({ path: join(directory, 'modeling-compact-toolbar.png') })
  await page.keyboard.press('Escape')
  await resize(1440)
  await expect(modeling).toBeVisible()
  await page.screenshot({ path: join(directory, 'modeling-toolbar.png') })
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
async function exerciseMeshContextMenu(page) {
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
  await menu.getByRole('menuitem', { name: 'Array…', exact: true }).click()
  const array = page.getByRole('region', { name: 'Object Array', exact: true })
  await array.getByLabel('Pattern', { exact: true }).selectOption('grid')
  await expect(array.getByRole('status')).toHaveText('3 new objects · 16 object limit')
  await expect(array.getByRole('button', { name: 'Apply Array', exact: true })).toBeEnabled()
  await array.getByRole('button', { name: 'Cancel Array', exact: true }).click()
  await chooseCommand(page, 'Tools', 'Enable 3D Snap')
  const snap = page.getByRole('group', { name: '3D modeling tools' }).getByRole('button', { name: 'Snap On', exact: true })
  await expect(snap).toBeVisible()
  await chooseCommand(page, 'Tools', '3D Snap Settings…')
  await expect(page.getByRole('checkbox', { name: 'Enable 3D Snap', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(snap).toBeFocused()
  await chooseCommand(page, 'Tools', 'Line Clone…')
  const line = page.getByRole('region', { name: 'Line Clone', exact: true })
  await expect(line.getByRole('textbox', { name: 'Number of clones', exact: true })).toHaveValue('2')
  await expect(line.getByRole('button', { name: 'Apply Line Clone', exact: true })).toBeEnabled()
  await line.getByRole('button', { name: 'Draw span', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(line.getByRole('button', { name: 'Draw span', exact: true })).toBeEnabled()
  await page.screenshot({ path: join(directory, 'line-clone-tools.png') })
  await line.getByRole('button', { name: 'Cancel Line Clone', exact: true }).click()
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

/** Close a child via its own Dock panel command and return focus to the parent. */
async function dockWindow(child, parent) {
  await Promise.all([child.waitForEvent('close'), child.getByRole('button', { name: 'Dock panel', exact: true }).click().catch(error => {
    if (!child.isClosed() || !error.message.includes('Target page, context or browser has been closed')) throw error
  })])
  await parent.bringToFront()
}

/** Create and paint a texture from its own editor mode, then assert the
 * portable asset contains the editable recipe with no new composition layer. */
async function exerciseTextureEdit(application, page, expectedLayers) {
  const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  await modes.getByRole('button', { name: 'Texture Edit', exact: true }).click()
  await page.getByRole('region', { name: 'Texture Edit', exact: true }).getByRole('button', { name: 'New texture / sprite', exact: true }).click()
  const painting = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const name = painting.getByRole('textbox', { name: 'Image document name', exact: true })
  await name.fill('Mode test texture')
  await name.press('Tab')
  const canvas = painting.locator('canvas[aria-label="Image painting canvas"]')
  await canvas.click()
  await page.screenshot({ path: join(directory, 'texture-edit.png') })
  await painting.getByRole('button', { name: 'Save as Asset', exact: true }).click()
  await expect(page.getByText('Saved to project assets.', { exact: true })).toBeVisible()
  const saved = await saveProject(application, page, join(directory, 'texture-edit-saved.chorono.json'))
  const asset = saved.assets.find(item => item.name === 'Mode test texture')
  assert.ok(asset?.editableImage)
  assert.equal(saved.layers.length, expectedLayers)
  await page.getByRole('region', { name: 'Texture Edit', exact: true }).getByText('Mode test texture', { exact: true }).waitFor()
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
    await openProject(page, fixture)
    const fixtureSource = JSON.parse(await readFile(fixture, 'utf8'))
    const modes = page.getByRole('navigation', { name: 'Editor mode' }), workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
    await modes.getByRole('button', { name: '3D Modeling', exact: true }).click()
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
        await exerciseNativeModelPanels(application, page)
        report.detachedPanels = true
        console.log('Packaged Inspector and 3D Viewport: detached input and docking passed')
        await exerciseDesktopModelMenus(application, page)
        report.modelMenuRoutes = true
        console.log('Packaged 3D menus: workspace and panel routing, toolbar order, compact layout and modifier Undo passed')
      }
      if (name === 'Inset') {
        await exerciseMeshContextMenu(page)
        report.meshContextMenu = true
        report.componentGizmos = true
        report.componentRegions = true
        console.log('Packaged 3D tools: scene menus, five component gizmos, region selection and component Undo/Redo passed')
      }
      await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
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
      if (name === 'Subdivision') assert.ok(primitives.reduce((n, p) => n+glb.accessors[p.indices].count, 0) > 24*6)
      if (name === 'Skin') assert.equal(glb.skins, undefined)
      await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
      report.cases.push({ name, numericUndoRedo: true, uvChannels: 2, glbPrimitives: primitives.length, saved: true })
      console.log(`Packaged ${name}: Undo/Redo, UV/material GLB passed`)
    }
    const savedPath = join(directory, 'modeling-saved.chorono.json'), saved = await saveProject(application, page, savedPath)
    assert.equal(saved.projectModelScenes.length, 11)
    const skin = saved.projectModelScenes.find(s => s.name === 'Acceptance Skin').model3d.modeling.objects[0].modifierStack.modifiers.at(-1).settings.source
    assert.equal(skin.bones.find(b => b.id === 'bone_tip').poseDelta.rotation.z, 20); assert.equal(skin.morphs[0].id, 'corrective_test')
    await chooseCommand(page, 'Edit', 'Undo'); const undone = await saveProject(application, page, join(profile, 'undone.json'))
    assert.equal(undone.projectModelScenes.at(-1).model3d.modeling.objects[0].modifierStack.modifiers.at(-1).settings.renderLevels, 2)
    await chooseCommand(page, 'Edit', 'Redo'); await saveProject(application, page, savedPath)
    await modes.getByRole('button', { name: '2D Graphics', exact: true }).click()
    await openProject(page, savedPath)
    await modes.getByRole('button', { name: '3D Modeling', exact: true }).click()
    await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Acceptance Subdivision', exact: true }).click()
    await page.getByRole('treeitem', { name: 'Box', exact: true }).click(); await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Render Levels', exact: true })).toHaveValue('3')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await exerciseTextureEdit(application, page, saved.layers.length)
    report.textureEdit = true
    console.log('Packaged Texture Edit: painted editable project asset passed')
    await modes.getByRole('button', { name: '2D Graphics', exact: true }).click()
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
