const { spawnSync } = require('node:child_process')
const { sourceRevision } = require('../sourceRevision.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { ProjectStore } = require('../store.cjs')
const { SCENE } = require('../files.cjs')
const { sceneModes } = require('../../hub/scene-modes.cjs')

/** Exercise the folder broker with synthetic media and an isolated profile. */
async function mixedProject(t) {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-mixed-')))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, root)
  const scene = JSON.stringify({
    formatVersion: '1.0.0',
    composition: { id: 'Intro', width: 320, height: 200, durationMs: 500, frameRate: 30 },
    layers: [], timelines: [],
    assets: [
      { id: 'paint', type: 'image', name: 'paint.png', url: 'data:image/png;base64,cGFpbnQ=',
        editableImage: { id: 'paint', frames: ['a'], layers: [] } },
      { id: 'mesh', type: 'model3d', name: 'shape.glb', url: 'data:model/gltf-binary;base64,bWVzaA==' },
    ],
    projectModelScenes: [{ id: 'studio', name: 'Studio', model3d: { assetId: 'mesh' } }],
    editorSession: { version: 2, sessionId: 'old', media: [], workspace2D: { activeId: 'intro', scenes: [{ id: 'intro' }] } },
  })
  const opened = await store.create({ name: 'Mixed', scene, custom: false })
  store.activate(opened.project.key)
  return { root, store, ...opened }
}

test('mixed project keeps all document types after restart and rejects a stale draft', async t => {
  const { root, store, project, diskRevision, scene } = await mixedProject(t)
  const reopened = await new ProjectStore(root, root).openRecent(project.key)
  assert.equal(reopened.diskRevision, diskRevision)
  assert.equal(reopened.project.id, project.id)
  assert.deepEqual(sceneModes(JSON.parse(reopened.scene)).sort(), ['2d', '3d', 'image'])
  const external = JSON.parse(scene)
  external.composition.id = 'External'
  const path = join(project.folder, SCENE)
  await fs.writeFile(path, JSON.stringify(external))
  assert.deepEqual(await store.save(project.key, scene, diskRevision, true), { ok: false, code: 'REVISION_CONFLICT' })
  assert.deepEqual(JSON.parse(await fs.readFile(path, 'utf8')), external)
})

test('a lost 2D index is repaired from the published revision on restart without losing the previous version', async t => {
  const { root, store, project, diskRevision, scene } = await mixedProject(t)
  const next = JSON.parse(scene)
  next.composition.id = 'New cut'
  const rename = fs.rename
  let interrupted = false
  const mock = t.mock.method(fs, 'rename', async (from, to) => {
    if (to.includes('assets/scenes/2d/') && to.endsWith('index.chorono.json')) {
      interrupted = true
      throw new Error('interrupted')
    }
    return rename(from, to)
  })
  const result = await store.save(project.key, JSON.stringify(next), diskRevision, false)
  mock.mock.restore()
  assert.ok(interrupted)
  assert.equal(result.mirrorsSaved, false)
  assert.equal(await fs.readFile(join(project.folder, '.chorono-previous-source.json'), 'utf8'), scene)
  const broker = new ProjectStore(root, root)
  const reopened = await broker.openRecent(project.key)
  assert.equal(reopened.diskRevision, result.diskRevision)
  assert.notEqual(reopened.mirrorsSaved, false)
  for (const kind of ['2d', '3d']) {
    const dir = join(project.folder, 'assets/scenes', kind)
    const [id] = await fs.readdir(dir)
    const descriptor = JSON.parse(await fs.readFile(join(dir, id, 'index.chorono.json'), 'utf8'))
    assert.equal(descriptor.diskRevision, result.diskRevision)
  }
})

test('an externally modified derived scene is never overwritten on save or reopen', async t => {
  const { root, store, project, diskRevision, scene } = await mixedProject(t)
  const dir = join(project.folder, 'assets/scenes/2d')
  const [id] = await fs.readdir(dir)
  const file = join(dir, id, 'scene.chorono.json')
  const content = JSON.parse(await fs.readFile(file, 'utf8'))
  content.source.composition.id = 'Changed independently'
  const modified = JSON.stringify(content)
  await fs.writeFile(file, modified)
  const result = await store.save(project.key, scene, diskRevision, false)
  assert.equal(result.mirrorsSaved, false)
  const reopened = await new ProjectStore(root, root).openRecent(project.key)
  assert.equal(reopened.mirrorsSaved, false)
  assert.equal(await fs.readFile(file, 'utf8'), modified)
})

test('a previous-source backup failure does not publish a new main document', async t => {
  const { store, project, diskRevision, scene } = await mixedProject(t)
  const rename = fs.rename
  t.mock.method(fs, 'rename', async (from, to) => {
    if (to.endsWith('.chorono-previous-source.json')) throw new Error('backup failed')
    return rename(from, to)
  })
  await assert.rejects(store.save(project.key, scene + ' ', diskRevision, false), /backup failed/)
  assert.equal(await fs.readFile(join(project.folder, SCENE), 'utf8'), scene)
})

test('comparison leaves the recent index, active binding and disk project untouched', async t => {
  const { root, project, diskRevision, scene } = await mixedProject(t)
  const store = new ProjectStore(root, root)
  const cards = await store.cards()
  assert.deepEqual(await store.compareSource(project.key), {
    id: project.id, diskRevision, title: 'Intro', layers: 0, assets: 2, timelines: 0,
  })
  assert.deepEqual(await store.cards(), cards)
  assert.equal(await fs.readFile(join(project.folder, SCENE), 'utf8'), scene)
  assert.throws(() => store.activate(project.key), /Open the project/)
})

for (const edited of [true, false]) test('legacy index without hash verifies previous payload, external edit ' + edited, async t => {
  const { store, project, scene, diskRevision } = await mixedProject(t)
  const dir = join(project.folder, 'assets/scenes/2d')
  const [id] = await fs.readdir(dir)
  const file = join(dir, id, 'scene.chorono.json')
  const index = join(dir, id, 'index.chorono.json')
  const { sceneHash, diskRevision: ignored, ...metadata } = JSON.parse(await fs.readFile(index, 'utf8'))
  await fs.writeFile(index, JSON.stringify(metadata))
  const before = await fs.readFile(file, 'utf8')
  if (edited) await fs.writeFile(file, before.replace('Intro', 'Outside'))
  const result = await store.save(project.key, scene.replace('Intro', 'Revised'), diskRevision, false)
  assert.equal(result.ok, true)
  assert.equal(result.mirrorsSaved === false, edited)
  const actual = JSON.parse(await fs.readFile(file, 'utf8'))
  assert.equal(actual.name, edited ? 'Outside' : 'Revised')
})

for (const boundary of ['.chorono-pending-save.json', 'main.chorono.json', 'index.chorono.json']) {
  test('a real broker exit after ' + boundary + ' recovers one project revision', async t => {
    const { root, project, diskRevision } = await mixedProject(t)
    const child = spawnSync(process.execPath, [join(__dirname, 'interruptSave.cjs'), root, project.key, boundary],
      { encoding: 'utf8', timeout: 15000 })
    assert.equal(child.status, 86, child.stderr || child.error?.message)
    const expectedNew = boundary !== '.chorono-pending-save.json'
    const opened = await new ProjectStore(root, root).openRecent(project.key)
    assert.notEqual(opened.mirrorsSaved, false)
    assert.equal(opened.diskRevision !== diskRevision, expectedNew)
    const source = JSON.parse(opened.scene)
    assert.equal(source.assets[0].editableImage.id, 'paint')
    assert.equal(source.composition.id, expectedNew ? 'Revised' : 'Intro')
    assert.equal(source.projectModelScenes[0].name, expectedNew ? 'New studio' : 'Studio')
    for (const kind of ['2d', '3d']) {
      const dir = join(project.folder, 'assets/scenes', kind)
      const [id] = await fs.readdir(dir)
      const index = JSON.parse(await fs.readFile(join(dir, id, 'index.chorono.json'), 'utf8'))
      assert.equal(index.diskRevision, opened.diskRevision)
      assert.equal(index.sceneHash, sourceRevision(await fs.readFile(join(dir, id, 'scene.chorono.json'))))
      assert.equal(index.name, kind === '2d' ? source.composition.id : source.projectModelScenes[0].name)
    }
    await assert.rejects(fs.stat(join(project.folder, '.chorono-pending-save.json')), { code: 'ENOENT' })
  })
}
