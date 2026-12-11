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
