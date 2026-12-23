const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { createHash } = require('node:crypto')
const { ProjectStore } = require('../store.cjs')

/** Use isolated project and profile roots, without any application state. */
async function setup(t) {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'project-media-test-')))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, root)
  const scene = JSON.stringify({ composition: { id: 'scene' }, layers: [], timelines: [], assets: [] })
  const settings = { name: 'Source', custom: false, scene }
  const { project } = await store.create(settings)
  store.activate(project.key)
  const copyKey = await store.beginMediaCopy()
  t.after(() => store.endMediaCopy(copyKey))
  return { store, project, copyKey, input: { ...settings, name: 'Copy', copyKey } }
}

const model = Buffer.alloc(32)
model.write('glTF')
model.writeUInt32LE(2, 4)
model.writeUInt32LE(model.length, 8)
const frame = Buffer.alloc(40)
frame.set([137, 80, 78, 71, 13, 10, 26, 10])
const digest = data => createHash('sha256').update(data).digest('hex')

test('copies inactive HDR from the active project with an empty picker cache and verifies reopened bytes', async t => {
  const { store, project, input } = await setup(t)
  const bytes = Buffer.from('test environment'), hdrHash = digest(bytes)
  const relative = join('assets','other','chorono-hdr-' + hdrHash + '.hdr')
  await fs.writeFile(join(project.folder, relative), bytes)
  const saved = JSON.parse(input.scene)
  const present = { ...saved, layers:[{ id:'lit', model3d:{ renderEnvironment:{ hdrHash } } }] }
  saved.editorSession = { version:2, workspace2D:{activeId:'a',scenes:[{id:'a'},{id:'b',present}]} }
  const copy = await store.create({...input,scene:JSON.stringify(saved)})
  store.activate(copy.project.key)
  const local = join(copy.project.folder, relative)
  await fs.unlink(join(project.folder,relative))
  assert.equal(await store.renderEnvironment(hdrHash,copy.project.key), local)
  assert.deepEqual(await fs.readFile(local), bytes)
  await fs.writeFile(local,Buffer.from('altered'))
  await assert.rejects(store.renderEnvironment(hdrHash,copy.project.key),/hash mismatch/)
  await assert.rejects(store.renderEnvironments.mirror(copy.project.folder,saved),/hash mismatch/)
})

test('copy borrows history media, stages new bytes and remains readable without its source', async t => {
  const { store, project, copyKey, input } = await setup(t)
  await store.prepareMedia(project.key, undefined, 'model', [digest(model)], model)
  await store.prepareMedia(undefined, copyKey, 'model', [digest(model)])
  await store.prepareMedia(undefined, copyKey, 'frame', [digest(frame)], frame)
  const copied = await store.create(input)
  await store.endMediaCopy(copyKey)
  await fs.rename(project.folder, project.folder + '-offline')
  const opened = await store.openRecent(copied.project.key)
  store.activate(opened.project.key)
  assert.deepEqual(Buffer.from(await store.readSequenceFrame(digest(frame))), frame)
  assert.deepEqual(Buffer.from(await store.readProjectModel(digest(model))), model)
  await assert.rejects(store.prepareMedia(project.key, undefined, 'model', [digest(model)]))
  await assert.rejects(store.create(input), /expired/)
})

test('damage, missing dependency, invalid identifier and cancellation cannot publish a copy', async t => {
  const { store, project, copyKey, input } = await setup(t)
  await assert.rejects(store.prepareMedia(undefined, copyKey, 'frame', ['../bad']))
  await assert.rejects(store.prepareMedia(undefined, copyKey, 'frame', Array(257).fill(digest(frame))))
  await store.prepareMedia(undefined, copyKey, 'frame', [digest(frame)])
  await assert.rejects(store.create(input))
  await store.prepareMedia(project.key, undefined, 'frame', [digest(frame)], frame)
  await fs.writeFile(join(project.folder, 'assets/render-sequences', digest(frame) + '.png'), Buffer.alloc(40))
  await assert.rejects(store.create(input), /Damaged/)
  await assert.rejects(store.prepareMedia(project.key, undefined, 'frame', [digest(frame)]), /Damaged/)
  await store.endMediaCopy(copyKey)
  await assert.rejects(store.create(input), /expired/)
  await assert.rejects(fs.stat(join(project.folder, '..', 'Copy')), { code: 'ENOENT' })
})

test('generated media cannot move, change names or be shadowed by user files', async t => {
  const { store, project: { folder, key } } = await setup(t)
  await store.writeProjectModel(key, digest(model), model)
  await store.writeSequenceFrame(key, digest(frame), frame)
  const path = 'assets/models/' + digest(model) + '.glb'
  const old = 'assets/models/hero-0123456789abcdef.glb'
  const user = 'assets/models/hero.glb'
  for (const name of [old, user]) await fs.writeFile(join(folder, name), model)
  for (const source of [path, old, 'assets/render-sequences/' + digest(frame) + '.png', 'assets/models', 'assets/render-sequences']) {
    for (const kind of ['rename', 'move', 'copy', 'merge']) {
      await assert.rejects(store.changeAssetFolder(key, { kind, source, destination: 'assets/raw', name: 'new.glb' }))
    }
  }
  await assert.rejects(store.changeAssetFolder(key, { kind: 'rename', source: user, name: 'a'.repeat(64) + '.glb' }), /reserved/)
  await store.changeAssetFolder(key, { kind: 'move', source: user, destination: 'assets/raw' })
  assert.deepEqual(await fs.readFile(join(folder, 'assets/raw/hero.glb')), model)
  assert.deepEqual(Buffer.from(await store.readProjectModel(digest(model))), model)
  assert.deepEqual(Buffer.from(await store.readSequenceFrame(digest(frame))), frame)
})

test('unchanged reference saves skip payload reads, same-size damage and removal invalidate reuse', async t => {
  const { store, project } = await setup(t)
  const hash = digest(frame)
  const target = join(project.folder, 'assets/render-sequences', hash + '.png')
  const memo = new (require('../sequenceMedia.cjs').VerifiedFrames)()
  const check = () => store.prepareMedia(project.key, undefined, 'frame', [hash])
  await store.prepareMedia(project.key, undefined, 'frame', [hash], frame)
  await check()
  assert.equal(await memo.check(project.folder, hash), frame.length)
  assert.equal(await memo.check(project.folder, hash), 0)
  const stat = await fs.stat(target)
  const bad = Buffer.from(frame)
  bad[39]++
  await fs.writeFile(target, bad)
  await fs.utimes(target, stat.atime, stat.mtime)
  await assert.rejects(check(), /Damaged/)
  await fs.unlink(target)
  await assert.rejects(check())
})
