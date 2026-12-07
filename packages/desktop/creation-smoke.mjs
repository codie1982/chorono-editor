import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'
import { expect } from 'playwright/test'
import { chooseCommand, createNamedScene, finishNumericPrimitive, saveProject, saveModelGlb, smokePort } from './smoke.mjs'
const root = fileURLToPath(new URL('../../', import.meta.url)), directory = resolve(process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? join(root, 'build/desktop'))
const executablePath = join(directory, 'mac-arm64/Chorono Editor.app/Contents/MacOS/Chorono Editor')
const profile = await mkdtemp(join(tmpdir(), 'chorono-creation-electron-')), report = { cases: [], errors: [] }
let application, origin
await mkdir(directory, { recursive: true })
/** Real packaged Electron acceptance. Every source object comes from native
 * mouse controls; downloads and reopened source are checked by stable IDs. */
try {
  application = await electron.launch({ executablePath, timeout: 30_000, args: [`--user-data-dir=${profile}`], env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: await smokePort() } })
  const page = await application.firstWindow({ timeout: 30_000 }); page.setDefaultTimeout(20_000)
  page.on('pageerror', e => report.errors.push(e.message))
  assert.equal(await application.evaluate(({ app }) => app.isPackaged), true)
  const { version } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'))
  assert.equal(await application.evaluate(({ app }) => app.getVersion()), version)
  assert.equal(await realpath(await application.evaluate(({ app }) => app.getPath('userData'))), await realpath(profile))
  await page.waitForFunction(() => window.choronoDesktop === true)
  origin = new URL(page.url()).origin; assert.equal((await fetch(origin)).status, 403)
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1050))
  await page.getByRole('button', { name: 'Open editor', exact: true }).click()
  const modes = page.getByRole('navigation', { name: 'Editor mode' }), workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  for (const kind of ['box', 'cylinder', 'cone', 'sphere', 'plane', 'rectangle', 'circle', 'ellipse']) {
    await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
    await createNamedScene(page, `Creation ${kind}`)
    const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true }), name = kind[0].toUpperCase() + kind.slice(1)
    await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
    const category = page.getByRole('button', { name: 'Polygon / Primitive', exact: true })
    await expect(category).toBeEnabled()
    await category.press(kind === 'box' ? 'Enter' : 'ArrowDown')
    await page.getByRole('button', { name: `Add ${kind}`, exact: true }).press('Enter')
    await page.getByLabel('Creation plane', { exact: true }).selectOption('xy')
    if (kind === 'cylinder') {
      const color = page.getByRole('textbox', { name: 'Preview wire color', exact: true })
      await color.fill('#e9a84b')
      await color.press('Enter')
      const segments = page.getByRole('textbox', { name: 'Radial segments', exact: true })
      await segments.fill('8')
      await segments.press('Enter')
      await expect(segments).toHaveValue('8')
    }
    const r = await viewport.locator('canvas').boundingBox(), x = r.x + r.width * .33, y = r.y + r.height * .8
    const guide = viewport.getByRole('group', { name: 'Creation measurements', exact: true })
    if (kind === 'box') {
      await expect(viewport.getByText('⌘ Square · Shift Draw from center', { exact: true })).toBeVisible()
      await page.keyboard.down('Meta')
      await page.keyboard.down('Shift')
    }
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 100, y - 55, { steps: 8 })
    if (kind === 'box') {
      const width = Number(await page.getByRole('textbox', { name: 'Creation width', exact: true }).inputValue())
      const depth = Number(await page.getByRole('textbox', { name: 'Creation depth', exact: true }).inputValue())
      assert.ok(width > 0)
      assert.equal(width, depth)
    }
    if (['box', 'plane', 'rectangle'].includes(kind)) {
      await expect(guide.getByText(/^W .+ cm$/)).toBeVisible()
      await expect(guide.getByText(/^L .+ cm$/)).toBeVisible()
    } else await expect(guide.getByText(/^R .+ cm$/)).toBeVisible()
    if (kind === 'box') {
      const width = page.getByRole('textbox', { name: 'Creation width', exact: true })
      const depth = page.getByRole('textbox', { name: 'Creation depth', exact: true })
      await expect.poll(async () => {
        const w = Number(await width.inputValue()), d = Number(await depth.inputValue())
        return w > 0 && w === d
      }).toBe(true)
    }
    if (kind === 'box' || kind === 'cylinder') await page.screenshot({ path: join(directory, `creation-${kind}-base.png`) })
    await page.mouse.up()
    if (kind === 'box') {
      await page.keyboard.up('Shift')
      await page.keyboard.up('Meta')
    }
    if (['box', 'cylinder', 'cone', 'ellipse'].includes(kind)) {
      await expect(page.getByRole('treeitem', { name, exact: true })).toHaveCount(0)
      const field = page.getByLabel(kind === 'ellipse' ? 'Creation second radius' : 'Creation height', { exact: true })
      await expect(field).toHaveValue('0')
      const secondary = guide.getByText(kind === 'ellipse' ? /^R₂ .+ cm$/ : /^H .+ cm$/)
      await expect(secondary).toHaveText(kind === 'ellipse' ? 'R₂ 0 cm' : 'H 0 cm')
      await page.mouse.move(x + 130, y - 145, { steps: 10 }); await expect(field).not.toHaveValue('0')
      await expect(secondary).toBeVisible()
      await expect(secondary).not.toHaveText(kind === 'ellipse' ? 'R₂ 0 cm' : 'H 0 cm')
      await page.screenshot({ path: join(directory, `creation-${kind}-preview.png`) })
      await page.mouse.down(); await page.mouse.up()
    }
    await expect(page.getByRole('treeitem', { name, exact: true })).toBeVisible()
    await expect(guide).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(page.getByRole('treeitem', { name, exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
    await page.getByRole('button', { name: 'Redo', exact: true }).click(); await page.getByRole('treeitem', { name, exact: true }).click()
    const curve = ['rectangle', 'circle', 'ellipse'].includes(kind)
    if (curve) {
      await expect(page.getByRole('region', { name: 'Shape properties', exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Object Tools', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Clone', exact: true }).click(); await expect(page.getByRole('treeitem', { name: `${name} Copy`, exact: true })).toBeVisible()
    }
    await workspace.getByRole('button', { name: 'Export', exact: true }).click()
    if (curve) await expect(page.getByRole('list', { name: 'GLB export blockers' })).toContainText('native Shape curve GLB export is not supported')
    else {
      const glb = await saveModelGlb(application, page, join(directory, `creation-${kind}.glb`))
      assert.ok(glb.meshes.flatMap(mesh => mesh.primitives).some(p => p.attributes.TEXCOORD_0 !== undefined))
      if (kind === 'cylinder') assert.equal(glb.meshes.flatMap(mesh => mesh.primitives).reduce((sum, p) => sum + glb.accessors[p.indices ?? p.attributes.POSITION].count, 0), 84)
      assert.ok(glb.accessors.every(a => !a.min || [...a.min, ...a.max].every(Number.isFinite)))
    }
    await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    report.cases.push({ kind, mouse: true, undoRedo: true, glb: curve ? 'explicit curve preflight' : 'UV/material export', objects: curve ? 2 : 1 })
    console.log(`PASS packaged ${kind}`)
  }
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Creation box', exact: true }).click()
  await page.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Add box', exact: true }).press('Enter')
  await finishNumericPrimitive(page)
  await expect(page.getByRole('treeitem', { name: 'Box', exact: true })).toHaveCount(2)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  report.numericAlternativeCentered = true
  const path = join(directory, 'creation-saved.chorono.json'), saved = await saveProject(application, page, path)
  assert.equal(saved.projectModelScenes.length, 8)
  const box = saved.projectModelScenes.find(scene => scene.name === 'Creation box').model3d.modeling.objects[0].geometry
  assert.ok(box.width > 0 && box.height > 0)
  assert.ok(Math.abs(box.width - box.depth) < 1e-9)
  report.centeredSquareBox = true
  const before = JSON.stringify(saved.projectModelScenes)
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')]); await picker.setFiles(path)
  await page.getByText('Loaded scene from creation-saved.chorono.json', { exact: true }).waitFor()
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Creation ellipse', exact: true })).toBeVisible()
  const reopened = await saveProject(application, page, join(directory, 'creation-reopened.chorono.json'))
  assert.equal(JSON.stringify(reopened.projectModelScenes), before)
  report.portableRoundtrip = true
  assert.deepEqual(report.errors, [])
} catch (error) {
  report.failure = String(error)
  const page = await application?.firstWindow({ timeout: 1500 }).catch(() => null)
  await page?.screenshot({ path: join(directory, 'creation-failure.png') }).catch(() => {})
  throw error
} finally {
  let timer
  if (application) await Promise.race([application.close().catch(() => {}), new Promise(resolve => { timer = setTimeout(() => { application.process().kill('SIGKILL'); resolve() }, 5000) })]).finally(() => clearTimeout(timer))
  if (origin) report.serverStopped = await fetch(origin).then(() => false, () => true)
  await writeFile(join(directory, 'creation-electron-report.json'), JSON.stringify(report, null, 2))
  await rm(profile, { recursive: true, force: true })
  if (origin) assert.equal(report.serverStopped, true, 'The test-owned standalone server must stop with Electron.')
}
