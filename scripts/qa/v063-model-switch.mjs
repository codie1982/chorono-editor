import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { chooseCommand, openGraphicsCanvas, resizeWindow, smoke } from '../../packages/desktop/smoke.mjs'

/** Use two self-contained GLBs that each fit the model budget but together
 * exceed it. Source files stay read-only. No project credentials are logged. */
const [oldPath, newPath] = process.argv.slice(2)
assert.ok(oldPath && newPath, 'Pass two GLBs, e.g. Ada-Birlikte.glb and Ada-Toon.glb')
const output = await mkdtemp(join(process.cwd(), 'build/qa-v063-switch-'))
const project = 'Model switch'
const button = (root, name) => root.getByRole('button', { name, exact: true })
const input = async path => ({ name: basename(path), mimeType: 'model/gltf-binary', data: (await readFile(path)).toString('base64') })
const old = await input(oldPath), replacement = await input(newPath)
console.log('Evidence', output)

/** Poll read-only observers for completed deliveries, with a bounded deadline. */
async function until(read, check) {
  for (let n = 0; n < 60; ++n) {
    const value = await read()
    if (check(value)) return value
    await delay(150)
  }
  throw new Error('Model delivery did not reach the expected state.')
}

await smoke(async ctx => {
  const { page } = ctx
  const file = await beginFolder(ctx, project)
  await openGraphicsCanvas(page)
  await resizeWindow(ctx.application, page, 1320, 860)
  const samples = []
  let sampling = false, phase = 'empty'
  let finalModels
  /** Working set in KiB for tabs. This is sampled separately from cache estimates. */
  async function sample() {
    if (sampling) return
    sampling = true
    try {
      const kib = await ctx.application.evaluate(({ app }) => app.getAppMetrics().filter(m => m.type === 'Tab')
        .reduce((sum, m) => sum + m.memory.workingSetSize, 0))
      samples.push({ phase, kib })
    } finally { sampling = false }
  }
  await sample()
  const timer = setInterval(() => void sample().catch(() => {}), 250)
  try {
    await exerciseDesktopMCP(page, ctx.profile, output, ctx.port, async call => {
      const read = () => call('get_scene', {})
      const write = async (name, args = {}) => {
        const { revision, readToken } = await read()
        return call(name, { ...args, expectedRevision: revision, readToken })
      }
      phase = 'original'
      const { addedProjectModelSceneIds: [id] } = await write('import_asset', { ...old, projectSceneName: 'Original' })
      const original = (await read()).scene.projectModelScenes.find(row => row.id === id)
      const assetId = original.model3d.assetId
      const review = () => call('get_project_asset_usage', { assetId })
      const before = await review()
      const limit = 128 * 1024 ** 2
      assert.equal(before.modelMemory.residency.maxBytes, limit)
      const initial = before.modelMemory.admission.estimatedBytes
      const grant = await read()
      await write('select_project_document', { kind: '3d', id })
      const nav = page.getByRole('navigation', { name: '3D workspace · Beta', exact: true })
      await nav.waitFor()
      phase = 'draft'
      await until(review, state => state.modelMemory.residency.protectedBytes >= initial)
      const chooser = nav.getByRole('combobox', { name: '3D workspace' })
      if (await chooser.isVisible()) await chooser.selectOption({ label: 'Render' })
      else await button(nav, 'Render').click()
      await button(page.getByRole('region', { name: 'Camera and frame' }), 'Add Camera from View').click()
      await page.getByText('Unsaved detail', { exact: true }).waitFor()
      const blocked = await read()
      assert.equal(blocked.writeBlocked, 'SOURCE_DRAFT_ACTIVE')
      assert.equal(blocked.readToken, undefined)
      const stale = { assetId, sourceRevision: before.sourceRevision, ...replacement, expectedRevision: grant.revision, readToken: grant.readToken }
      await assert.rejects(call('reimport_asset', stale), error => error.message.includes('SOURCE_DRAFT_ACTIVE')
        && error.message.includes('"currentRevision":' + blocked.revision))
      assert.equal((await review()).sourceRevision, before.sourceRevision)
      console.log('PASS MCP rejects draft overwrite at revision', blocked.revision)
      const detail = page.locator('[data-panel="itemDetail"]')
      await button(detail, '← Back').click()
      const decision = page.getByRole('group', { name: 'Unsaved detail changes' })
      await button(decision, 'Stay').click()
      await button(detail, '← Back').click()
      await button(decision, 'Save as new 3D scene…').click()
      const name = page.getByRole('textbox', { name: '3D scene name', exact: true })
      await name.press('Escape')
      await button(decision, 'Save as new 3D scene…').click()
      await name.fill('Camera copy')
      await page.screenshot({ path: join(output, 'decision.png') })
      await name.press('Enter')
      await nav.waitFor({ state: 'hidden' })
      const afterCopy = (await read()).scene
      const copy = afterCopy.projectModelScenes.find(row => row.name === 'Camera copy')
      assert.notEqual(copy.model3d.assetId, assetId)
      assert.deepEqual(afterCopy.projectModelScenes.find(row => row.id === id), original)
      assert.notDeepEqual(copy.model3d, { ...original.model3d, assetId: copy.model3d.assetId })
      await assert.rejects(call('reimport_asset', stale), /SOURCE_REVISION_CONFLICT|SOURCE_DOCUMENT_CHANGED/)
      console.log('PASS Stay, Escape, named draft copy, independent model identity and stale request')
      phase = 'mcp'
      const refreshed = await write('reimport_asset', { assetId, sourceRevision: (await review()).sourceRevision, ...replacement })
      const { residency, admission } = refreshed.modelMemory
      assert.ok(admission.estimatedBytes + initial > limit)
      assert.ok(residency.peakBytes <= limit)
      const find = async () => (await read()).scene.projectModelScenes.find(row => row.id === id)
      const updated = await find()
      assert.equal(updated.model3d.assetId, assetId)
      assert.notEqual(updated.model3d.content.instances.primary.revision, original.model3d.content.instances.primary.revision)
      assert.deepEqual((await read()).scene.projectModelScenes.find(row => row.id === copy.id), copy)
      console.log('PASS handoff', JSON.stringify({ initial, next: admission.estimatedBytes, peak: residency.peakBytes, limit }))
      await write('undo')
      assert.deepEqual(await find(), original)
      phase = 'ui'
      await write('select_project_document', { kind: '2d', id: (await call('list_project_documents', {})).active2DId })
      const tree = page.getByRole('region', { name: 'Project tree' }).first()
      if (!await tree.isVisible()) await page.getByRole('tab', { name: 'Project', exact: true }).click()
      await tree.getByRole('searchbox').fill(old.name)
      const row = tree.locator('.desktop-project-tree-row').filter({ hasText: old.name }).first()
      const openMenu = async () => {
        await row.click({ button: 'right' })
        await page.getByText('Reimport model…', { exact: true }).first().click()
      }
      page.once('dialog', dialog => dialog.dismiss())
      await openMenu()
      assert.deepEqual(await find(), original)
      console.log('PASS UI reimport cancelled, original preserved')
      page.once('dialog', dialog => dialog.accept())
      const [picker] = await Promise.all([page.waitForEvent('filechooser'), openMenu()])
      await picker.setFiles(resolve(newPath))
      await until(find, model => model.model3d.content.instances.primary.revision === updated.model3d.content.instances.primary.revision)
      assert.deepEqual((await read()).scene.projectModelScenes.find(row => row.id === copy.id), copy)
      await page.screenshot({ path: join(output, 'replaced.png') })
      await write('undo')
      assert.deepEqual(await find(), original)
      await write('redo')
      assert.deepEqual(await find(), updated)
      finalModels = (await read()).scene.projectModelScenes
      console.log('PASS UI replacement, Undo and Redo')
    })
    const dialog = page.getByRole('dialog', { name: 'Agent connections' })
    await button(dialog, 'Close').click()
    await chooseCommand(page, 'File', 'Save Project')
    await until(async () => JSON.parse(await readFile(file, 'utf8')), scene => scene.projectModelScenes?.length === 2)
    clearInterval(timer)
    await ctx.restart()
    const home = ctx.page.getByRole('region', { name: 'Chorono Home', exact: true })
    await button(home, 'Recent projects').click()
    await home.locator('.desktop-project-card').filter({ hasText: project }).click()
    await button(home, 'Open Project').click()
    // The project saved an active composition. The gallery may briefly appear
    // while the native host restores that canvas after a cold restart.
    await ctx.page.getByTestId('canvas-viewport').filter({ visible: true }).waitFor({ timeout: 30000 })
    await exerciseDesktopMCP(ctx.page, ctx.profile, output, ctx.port, async call => {
      const { scene } = await call('get_scene', {})
      assert.deepEqual(scene.projectModelScenes, finalModels)
      for (const model of finalModels) {
        const usage = await call('get_project_asset_usage', { assetId: model.model3d.assetId })
        assert.deepEqual(usage.models3D, [model.id])
      }
      console.log('PASS cold restart retains both model revisions and their private camera settings')
    })
  } catch (error) {
    await ctx.page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
    throw error
  } finally {
    clearInterval(timer)
    await writeFile(join(output, 'rss.json'), JSON.stringify(samples))
    console.log('Tab working set KiB', samples[0].kib, 'sampled peak', Math.max(...samples.map(item => item.kib)))
  }
})
