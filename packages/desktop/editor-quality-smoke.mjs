import assert from 'node:assert/strict'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'
import { chooseCommand, saveProject, smokePort } from './smoke.mjs'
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
    { id: 'line', name: 'Horizontal path', type: 'path', transform: at(35, 350), opacity: 1,
      path: { anchors: [{ x: 0, y: 0, pointType: 'corner' }, { x: 500, y: 0, pointType: 'corner' }], closed: false } }],
  timelines: [{ id: 'quality', name: 'Motion', durationMs, autoplay: false, loop: false,
    tracks: [], layerIds: ['hero', 'auto', 'rec', 'line'] }], parameters: [], bindings: [], triggers: [], initialState: {},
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
    ['properties', 'geometryEdit', 'geometryModifiers'])
  await chooseCommand(page, 'Window', 'Show Physics')
  await page.locator('[data-dock-tab="physicsSimulations"]').waitFor()
  await chooseCommand(page, 'Window', 'Settings…')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Viewport' }).waitFor()
  assert.equal(await settings.getByRole('checkbox', { name: 'Show motion path' }).isChecked(), true)
  const snapping = settings.getByRole('checkbox', { name: 'Enable snapping' })
  await snapping.uncheck()
  assert.equal(await snapping.isChecked(), false)
  await settings.getByRole('tab', { name: 'Workspace' }).click()
  await settings.getByRole('button', { name: 'Reset Panel Layout' }).click()
  await settings.getByRole('tab', { name: 'Projects' }).click()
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
  await settings.getByRole('tab', { name: 'Viewport' }).click()
  await snapping.uncheck()
  await page.screenshot({ path: join(output, 'qa-settings.png') })
  await settings.getByRole('button', { name: 'Done' }).click()
  assert.equal(await page.locator('[data-dock-tab="physicsSimulations"]').count(), 0)
  const gear = viewport.getByRole('button', { name: 'View options' })
  await gear.click()
  await viewport.getByRole('combobox', { name: 'Viewport projection' }).waitFor()
  await viewport.getByRole('button', { name: '2.5D viewport settings', exact: true }).waitFor()
  await page.screenshot({ path: join(output, 'qa-viewport.png') })
  await gear.click()
  console.log('2D dock, settings/default folder, shortcuts and viewport view control verified.')
}

/** Drive an independent copy, then actual normal-aligned path instances. */
async function editTools(application, page, profile, select) {
  const save = () => saveProject(application, page, join(profile, 'edit-tools.json'))
  await select('Manual card')
  await chooseCommand(page, 'Edit', 'Clone Tool…')
  const clone = page.getByRole('dialog', { name: 'Clone selection' })
  await clone.getByRole('button', { name: 'Independent Copy' }).waitFor()
  await clone.getByRole('button', { name: 'Linked Instance' }).waitFor()
  const link = clone.getByRole('button', { name: 'Linked Instance' })
  await link.click()
  assert.equal(await link.getAttribute('aria-pressed'), 'true')
  await page.screenshot({ path: join(output, 'qa-clone.png') })
  await clone.getByRole('button', { name: 'Clone', exact: true }).click()
  assert.ok((await save()).layers.some(layer => layer.instanceOf === 'hero'))
  await chooseCommand(page, 'Edit', 'Undo')
  await select('Manual card')
  await chooseCommand(page, 'Edit', 'Array Tool…')
  const array = page.getByRole('dialog', { name: 'Array selection' })
  await array.getByRole('button', { name: 'Array Grid' }).click()
  assert.equal(await array.getByRole('button', { name: 'Array Grid' }).getAttribute('aria-pressed'), 'true')
  await array.getByRole('button', { name: 'Apply array' }).click()
  assert.ok((await save()).layers.length > source.layers.length)
  await chooseCommand(page, 'Edit', 'Undo')
  await select('Manual card')
  await chooseCommand(page, 'Edit', 'Array Along Path…')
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
  application = await electron.launch({ executablePath, timeout: 30_000, args: ['--user-data-dir=' + profile],
    env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: await smokePort() } })
  assert.equal(await application.evaluate(({ app }) => app.isPackaged), true)
  assert.equal(await realpath(await application.evaluate(({ app }) => app.getPath('userData'))), await realpath(profile))
  page = await application.firstWindow()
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
  const threeDCreateCount = await page.getByRole('menu', { name: 'Create actions' }).getByText('3D Objects', { exact: true }).count()
  await page.keyboard.press('Escape')
  const fixture = join(profile, 'quality.chorono.json')
  await writeFile(fixture, JSON.stringify(source))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(fixture)
  await hierarchy.getByRole('treeitem', { name: 'Manual card', exact: true }).waitFor()
  await settingsAndDock(application, page, viewport, profile)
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
  await setKey.click()
  const manual = xKeys(await save(), 'hero')
  assert.equal(manual.length, 2)
  assert.deepEqual(manual.map(key => key.timeMs), [0, durationMs])
  assert.equal(manual[0].value, 100)
  assert.ok(Math.abs(manual[1].value - 180) < 3, JSON.stringify(manual))
  const end = viewport.getByRole('button', { name: 'Motion key 2000.00 milliseconds' })
  const dot = await end.boundingBox()
  assert.ok(dot, 'missing editable position key')
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2)
  await page.mouse.down()
  await page.mouse.move(dot.x + dot.width / 2 + 25, dot.y + dot.height / 2 + 15, { steps: 5 })
  await page.mouse.up()
  const moved = xKeys(await save(), 'hero')
  assert.deepEqual(moved.map(key => key.timeMs), [0, durationMs])
  assert.equal(moved[0].value, manual[0].value)
  assert.ok(moved[1].value > manual[1].value + 5)
  await chooseCommand(page, 'Edit', 'Undo')
  assert.deepEqual(xKeys(await save(), 'hero'), manual)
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
  await moveCard(page, viewport, 150, 270, 15, 0)
  assert.equal(xKeys(await save(), 'rec').length, 0)
  const play = timeline.getByTitle(/Play \/ Pause/).first()
  await play.click()
  await moveCard(page, viewport, 165, 270, 45, 18)
  if ((await play.innerText()).includes('Pause')) await play.click()
  assert.ok(xKeys(await save(), 'rec').some(key => key.timeMs > 0 && key.value > 140), 'REC produced no playback key')
  await mode('Manual').click()
  console.log('Set Key keeps both poses, viewport points drag at fixed times with one Undo, Auto and REC recorded correct frames.')

  await select('Manual card')
  await page.getByTitle('Effects', { exact: true }).click()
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
  for (const toast of await page.getByRole('alert').filter({ hasText: 'Exported' }).getByTitle('Dismiss').all()) {
    await toast.click({ timeout: 750 }).catch(() => undefined)
  }
  await page.screenshot({ path: join(output, 'qa-effects.png') })
  await chooseCommand(page, 'Edit', 'Undo')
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
  assert.equal(threeDCreateCount, 0)
  const model = join(profile, 'quality-arm.glb')
  await writeFile(model, armLoopGlb())
  const [mediaPicker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'From File…')])
  await mediaPicker.setFiles(model)
  await page.getByText('Open 3D Modeling to import this model.', { exact: true }).waitFor()
  assert.equal((await save()).layers.length, source.layers.length)
  await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling', exact: true }).click()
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
} catch (error) {
  await page?.screenshot({ path: join(output, 'qa-failure.png') }).catch(() => undefined)
  throw error
} finally {
  await application?.evaluate(({ app }) => setImmediate(() => app.exit(0))).catch(() => undefined)
  if (application && application.process().exitCode === null) await application.close().catch(() => undefined)
  await rm(profile, { recursive: true, force: true })
}
