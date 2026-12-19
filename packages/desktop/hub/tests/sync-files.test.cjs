const { test } = require('node:test')
const assert = require('node:assert/strict')
const io = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { assetPath, hash, installRemote, snapshot } = require('../sync-files.cjs')

test('sync inventories real project assets, excludes symlinks and saved scene definitions', async () => {
  const directory = await io.mkdtemp(join(tmpdir(), 'chorono-hub-assets-'))
  try {
    const root = await io.realpath(directory)
    const scene = 'assets/scenes/3d/0123456789abcdef01234567'
    await io.mkdir(join(root, scene, 'textures'), { recursive: true })
    await io.mkdir(join(root, 'assets/raw'), { recursive: true })
    await io.writeFile(join(root, scene, 'scene.chorono.json'), 'authoritative scene')
    await io.writeFile(join(root, scene, 'textures/Albedo.png'), 'pixels')
    await io.symlink(join(root, scene, 'textures/Albedo.png'), join(root, 'assets/raw/linked.png'))
    const result = await snapshot(root)
    assert.deepEqual([...result.files.keys()], [scene + '/textures/Albedo.png'])
    assert.ok(result.directories.includes(scene + '/textures'))
    assert.equal(assetPath('assets/raw/../other.png'), false)
    assert.equal(assetPath('assets/raw/CON.txt'), false)
  } finally { await io.rm(directory, { recursive: true, force: true }) }
})

test('the Hub cannot overwrite a changed local asset or commit an invalid checksum', async () => {
  const directory = await io.mkdtemp(join(tmpdir(), 'chorono-hub-conflict-'))
  try {
    const root = await io.realpath(directory)
    const relative = 'assets/raw/Asset.txt'
    await io.mkdir(join(root, 'assets/raw'), { recursive: true })
    const original = Buffer.from('current local content')
    const incoming = Buffer.from('updated remote content')
    await io.writeFile(join(root, relative), original)
    await assert.rejects(installRemote(root, relative, incoming, hash(Buffer.from('old local content')), hash(incoming), () => {}))
    await assert.rejects(installRemote(root, relative, incoming, hash(original), hash(original), () => {}))
    assert.deepEqual(await io.readFile(join(root, relative)), original)
    await installRemote(root, relative, incoming, hash(original), hash(incoming), () => {})
    assert.deepEqual(await io.readFile(join(root, relative)), incoming)
  } finally { await io.rm(directory, { recursive: true, force: true }) }
})

test('folder render media round-trips through allowed Hub paths and checks immutable names', async t => {
  const { readLocal, localMediaPath } = require('../sync-files.cjs')
  const { localHash, prepareFolders } = require('../transfer-files.cjs')
  const root = await io.realpath(await io.mkdtemp(join(tmpdir(), 'hub-media-')))
  t.after(() => io.rm(root, { recursive: true, force: true }))
  const png = Buffer.alloc(64, 7)
  const digest = hash(png)
  const remote = 'assets/other/chorono-frame-' + digest + '.png'
  const physical = 'assets/render-sequences/' + digest + '.png'
  assert.equal(localMediaPath(remote), physical)
  await prepareFolders(root, remote, () => {})
  await assert.rejects(installRemote(root, remote, Buffer.alloc(64), undefined, undefined, () => {}), /immutable/)
  await installRemote(root, remote, png, undefined, digest, () => {})
  assert.equal(await localHash(root, remote), digest)
  assert.deepEqual(await io.readFile(join(root, physical)), png)
  assert.deepEqual(await readLocal(root, remote, digest), png)
  const first = await snapshot(root)
  assert.equal(first.files.get(remote).hash, digest)
  assert.deepEqual(first.directories, ['assets/other'])
  await io.mkdir(join(root, 'assets/other'))
  assert.deepEqual((await snapshot(root)).directories, ['assets/other'])
  await io.rmdir(join(root, 'assets/other'))
  await io.writeFile(join(root, physical), Buffer.alloc(64))
  const damaged = await snapshot(root)
  assert.deepEqual(damaged.ignored, [physical])
  assert.deepEqual(damaged.directories, [])
  await assert.rejects(readLocal(root, remote))
})

test('synchronization includes files at the byte limit and reports larger ones', async t => {
  const { limit } = require('../sync-files.cjs')
  const root = await io.realpath(await io.mkdtemp(join(tmpdir(), 'hub-limit-')))
  t.after(() => io.rm(root, { recursive: true, force: true }))
  const path = 'assets/models/large.glb'
  await io.mkdir(join(root, 'assets/models'), { recursive: true })
  await io.writeFile(join(root, path), 'a')
  for (const delta of [-1, 0, 1]) {
    await io.truncate(join(root, path), limit + delta)
    const result = await snapshot(root)
    assert.equal(result.files.has(path), delta <= 0)
    assert.deepEqual(result.ignored, delta > 0 ? [path] : [])
  }
})
