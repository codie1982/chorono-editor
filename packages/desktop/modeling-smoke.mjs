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

/** Exercise the actual viewport context menus and restore the source before
 * the existing Inset modifier test. The fixture is an open one-face Plane. */
async function exerciseMeshContextMenu(page) {
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = viewport.locator('canvas')
  const component = page.getByRole('combobox', { name: 'Component type', exact: true })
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
  const snap = viewport.getByRole('button', { name: 'Snap On', exact: true })
  await expect(snap).toBeVisible()
  await chooseCommand(page, 'Tools', '3D Snap Settings…')
  await expect(viewport.getByRole('checkbox', { name: 'Enable 3D Snap', exact: true })).toBeFocused()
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
  await expect(component).toHaveValue('vertex')
  for (const [key, value, action] of [
    ['1', 'vertex', /^Target Weld$/],
    ['2', 'edge', /^Dissolve edge$/],
    ['4', 'border', /^Select all border edges/],
    ['5', 'element', /^Select all elements/],
  ]) {
    await page.keyboard.press(key)
    await expect(component).toHaveValue(value)
    await page.keyboard.press('Shift+F10')
    await expect(menu.getByRole('menuitem', { name: action })).toBeVisible()
    await page.keyboard.press('Escape')
  }
  await page.keyboard.press('3')
  await expect(component).toHaveValue('polygon')
  await canvas.click({ button: 'right' })
  await expect(menu.getByRole('menuitem', { name: 'Inset face', exact: true })).toBeEnabled()
  await page.screenshot({ path: join(directory, 'mesh-face-context.png') })
  await menu.getByRole('menuitem', { name: 'Extrude face', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Commit Extrude', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Commit Extrude', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Exit Edit Mode', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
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
      }
      if (name === 'Inset') {
        await exerciseMeshContextMenu(page)
        report.meshContextMenu = true
        console.log('Packaged 3D tools: View, Reference Clone, Grid Array, Snap, Line Clone and Edit Mesh passed')
      }
      await page.getByRole('tab', { name: 'Modifiers', exact: true }).click()
      if (name === 'Skin') {
        await page.getByRole('combobox', { name: 'Native active bone', exact: true }).selectOption('bone_tip')
        await expect(page.getByRole('textbox', { name: 'Native bone name', exact: true })).toHaveValue('Tip')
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
