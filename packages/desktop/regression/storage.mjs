import assert from 'node:assert/strict'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { open } from './project.mjs'
import { makeFolder, saveFolder } from './recovery.mjs'

/** Capture actual on-disk bytes, including project identity assigned by the native broker. */
async function prepare(ctx) {
  await open(ctx)
  const project = await makeFolder(ctx, 'Film')
  const bytes = await readFile(project.file, 'utf8')
  const changed = JSON.parse(bytes)
  changed.layers[0].name = 'Draft'
  return { project, bytes, changed }
}

const key = 'preview:valley:valley:main'
const read = (page, slot = key) => page.evaluate(id => window.choronoGameCheckpoints.read(id), slot)
const publish = (page, revision, next) => page.evaluate(args => window.choronoGameCheckpoints.compareAndSwap(...args), [key, revision, next])

export const storage = {
  '22': async function manualCheckpoint(ctx) {
    const { project, changed } = await prepare(ctx)
    const saved = await saveFolder(ctx.page, project, changed)
    assert(saved.ok && saved.checkpointSaved)
    const version = await ctx.page.evaluate(async id => {
      const api = window.choronoProjects
      const entry = (await api.tree(id)).find(item => item.name === 'versions').children[0]
      return api.readVersion(id, entry.path)
    }, project.key)
    assert.deepEqual(JSON.parse(version), changed)
    const reopened = await ctx.page.evaluate(key => window.choronoProjects.openRecent(key), project.key)
    assert.equal(reopened.diskRevision, saved.diskRevision)
    assert.equal(reopened.scene, version)
  },
  '23': async function isolateCopy(ctx) {
    const { project, bytes } = await prepare(ctx)
    const copy = await ctx.page.evaluate(async key => {
      const api = window.choronoProjects
      const copy = await api.duplicate(key)
      const result = await api.openRecent(copy.key)
      await api.activate(copy.key)
      return result
    }, project.key)
    assert.notEqual(copy.project.key, project.key)
    const change = JSON.parse(copy.scene)
    change.layers[0].name = 'Copy only'
    const result = await saveFolder(ctx.page, { key: copy.project.key, revision: copy.diskRevision }, change)
    assert(result.ok)
    assert.equal(JSON.parse(await readFile(join(copy.project.folder, 'content/main.chorono.json'))).layers[0].name, 'Copy only')
    assert.equal(await readFile(project.file, 'utf8'), bytes)
  },
  '24': async function optInBackup(ctx) {
    const { project, changed, bytes } = await prepare(ctx)
    changed.editorSession = { version: 2, sessionId: project.id }
    const draft = JSON.stringify(changed)
    const [off, on, latest] = await ctx.page.evaluate(async ([id, text]) => {
      const api = window.choronoProjects
      const disabled = await api.saveAutomaticBackup(id, text)
      await api.setBackupPreferences({ enabled: true, intervalMinutes: 4, retainedCopies: 1 })
      return [disabled, await api.saveAutomaticBackup(id, text), await api.latestAutomaticBackup(id)]
    }, [project.key, draft])
    assert.equal(off, null)
    assert(Number.isFinite(Date.parse(on.savedAt)))
    assert.equal(latest.savedAt, on.savedAt)
    const dir = join(dirname(dirname(project.file)), 'versions/automatic')
    const copies = (await readdir(dir)).filter(name => name.endsWith('.chorono.json'))
    assert.equal(copies.length, 1)
    assert.equal(await readFile(join(dir, copies[0]), 'utf8'), draft)
    assert.equal(await readFile(project.file, 'utf8'), bytes)
  },
  '25': async function importProjectAsset(ctx) {
    const { project } = await prepare(ctx)
    const path = join(ctx.profile, 'notes.txt')
    await writeFile(path, 'Original bytes')
    // Electron's file bridge accepts only a real File backed by a picker path.
    const input = await ctx.page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file' }))
    try {
      await input.setInputFiles(path)
      await input.evaluate((element, id) => window.choronoProjects.importAssetFiles(id, 'game/levels', [...element.files]), project.key)
    } finally { await input.dispose() }
    await writeFile(path, 'Edited original')
    const readCopy = max => ctx.page.evaluate(([id, max]) =>
      window.choronoProjects.readAsset(id, 'game/levels/notes.txt', max).then(bytes => Array.from(bytes)), [project.key, max])
    await assert.rejects(readCopy(4), /too large/)
    assert.equal(Buffer.from(await readCopy(1024)).toString(), 'Original bytes')
  },
  '26': async function gamePreviewPersistence(ctx) {
    await open(ctx)
    const { page } = ctx
    assert.equal((await read(page)).revision, null)
    assert(await publish(page, null, { issuedGeneration: 1, committedGeneration: 0 }))
    const pending = await read(page)
    const payload = JSON.stringify({ version: 1, gameId: 'valley', levelId: 'bridge', spawnId: 'west', tick: 60, progress: {}, consumed: [] })
    const checksum = createHash('sha256').update(JSON.stringify([key, 1, payload])).digest('hex')
    const record = { issuedGeneration: 1, committedGeneration: 1,
      current: { version: 1, generation: 1, bytes: Buffer.byteLength(payload), payload, checksum } }
    assert(await publish(page, pending.revision, record))
    await page.reload()
    assert.deepEqual((await read(page)).record, record)
    await assert.rejects(read(page, 'player:valley:valley:main'), /scope is unavailable/)
  },
  '27': async function competingGameSaves(ctx) {
    await open(ctx)
    const next = { issuedGeneration: 1, committedGeneration: 0 }
    const results = await Promise.all([publish(ctx.page, null, next), publish(ctx.page, null, next)])
    assert.deepEqual(results.sort(), [false, true])
    assert.deepEqual((await read(ctx.page)).record, next)
    await assert.rejects(read(ctx.page, 'preview:valley:valley:other'), /Invalid Game checkpoint key/)
    assert.equal((await read(ctx.page, 'preview:valley:valley:slot-2')).revision, null)
  },
}
