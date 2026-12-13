import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fixture, open, snapshot } from './project.mjs'

/** Create a folder under the temporary profile. Never use the real documents directory. */
export async function makeFolder({ application, page, profile }, name) {
  const folder = join(await realpath(profile), name)
  await mkdir(folder)
  await application.evaluate(({ dialog }, path) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [path] }
    }
  }, folder)
  const data = await page.evaluate(async input => {
    const api = window.choronoProjects
    await api.chooseDestination()
    const result = await api.create(input)
    await api.activate(result.project.key)
    return result
  }, { name, scene: JSON.stringify(fixture()), custom: true })
  assert((await realpath(data.project.folder)).startsWith(folder + sep))
  return { id: data.project.id, key: data.project.key, revision: data.diskRevision, file: join(data.project.folder, 'content/main.chorono.json') }
}

/** Send a previously captured project revision to the packaged persistence broker. */
export function saveFolder(page, project, scene) {
  return page.evaluate(({ key, revision, text }) =>
    window.choronoProjects.save(key, text, revision, true), { ...project, text: JSON.stringify(scene) })
}

/** Insert a higher-sequence emergency journal in this fixture's own tab.
 * The committed IndexedDB source must remain available as fallback. */
async function damagedJournal(page, scene, missingMedia) {
  await page.evaluate(({ scene, missingMedia }) => {
    const prefix = 'chorono.editor-recovery.v1.'
    const id = sessionStorage.getItem(prefix + 'tab')
    if (!id) throw Error('Missing recovery slot')
    const url = 'blob:missing'
    if (missingMedia) scene.assets = [{ id: 'photo', name: 'Missing', type: 'image', url }]
    localStorage.setItem(prefix + id, JSON.stringify({ id, sequence: 10000, savedAt: Date.now(),
      version: 2, json: JSON.stringify(scene), assetUrls: missingMedia ? [url] : [],
      history: missingMedia ? undefined : { version: 999 } }))
  }, { scene, missingMedia })
  await page.reload()
  const warning = page.getByRole('alert', { name: 'Local recovery' })
  await warning.waitFor({ state: 'attached' })
  assert.match(await warning.getAttribute('title'), missingMedia ? /media is missing/ : /History could not be restored/)
  const start = page.getByRole('button', { name: 'Open editor', exact: true })
  if (await start.isVisible()) await start.click()
}

export const recovery = {
  '06': async function damagedHistoryThenMissingMedia(ctx) {
    await open(ctx)
    const { page } = ctx
    await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
    const original = await snapshot(ctx)
    const intact = fixture()
    intact.timelines = original.timelines
    await damagedJournal(page, intact, false)
    const recovered = await snapshot(ctx)
    assert.deepEqual(recovered.timelines, original.timelines)
    await damagedJournal(page, intact, true)
    const fallback = await snapshot(ctx)
    assert.deepEqual(fallback.timelines, recovered.timelines)
    assert.deepEqual(fallback.assets, original.assets)
  },
  '07': async function writeFailureAndOutsideEdit(ctx) {
    await open(ctx)
    const project = await makeFolder(ctx, 'Draft')
    const old = await readFile(project.file, 'utf8')
    const revised = fixture()
    revised.layers[0].name = 'New source'
    const dir = join(project.file, '..')
    const mode = (await stat(dir)).mode & 0o777
    await chmod(dir, 0o500)
    try { await assert.rejects(saveFolder(ctx.page, project, revised), /EACCES|permission denied|operation not permitted/i) }
    finally { await chmod(dir, mode) }
    assert.equal(await readFile(project.file, 'utf8'), old)
    const retry = await saveFolder(ctx.page, project, revised)
    assert(retry.ok && retry.checkpointSaved)
    const external = JSON.stringify(fixture(2, 6))
    await writeFile(project.file, external)
    const stale = await saveFolder(ctx.page, { ...project, revision: retry.diskRevision }, fixture())
    assert.equal(stale.code, 'REVISION_CONFLICT')
    assert.equal(await readFile(project.file, 'utf8'), external)
  },
  '08': async function delayedProjectWrite(ctx) {
    await open(ctx)
    const a = await makeFolder(ctx, 'First')
    const original = await readFile(a.file, 'utf8')
    const change = fixture()
    change.layers[0].name = 'Late edit'
    let release
    const delayed = new Promise(resolve => { release = resolve }).then(() => saveFolder(ctx.page, a, change))
    const b = await makeFolder(ctx, 'Next')
    const before = await readFile(b.file, 'utf8')
    release()
    await assert.rejects(delayed, /Open this project/)
    const reopened = await ctx.page.evaluate(key => window.choronoProjects.openRecent(key), b.key)
    assert.equal(reopened.scene, before)
    assert.equal(await readFile(a.file, 'utf8'), original)
    assert.equal(await readFile(b.file, 'utf8'), before)
  },
}
