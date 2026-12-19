const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { test } = require('node:test')
const fs = require('node:fs/promises')
const { PoseStorage, materializePose } = require('./poseStorage.cjs')

/** Generate two identical BIN payloads whose JSON prefix lengths differ.
 * Each MiB has its own byte value to detect dropped or reordered data. */
function pose(padding, blocks = 16) {
  const json = Buffer.from('{"asset":{"version":"2.0"}} ' + ' '.repeat(padding))
  const unit = 1024 ** 2, offset = 28 + json.length
  const data = Buffer.alloc(offset + blocks * unit)
  data.write('glTF')
  data.writeUInt32LE(2, 4)
  data.writeUInt32LE(data.length, 8)
  data.writeUInt32LE(json.length, 12)
  data.write('JSON', 16)
  json.copy(data, 20)
  data.writeUInt32LE(blocks * unit, offset - 8)
  data.write('BIN', offset - 4)
  for (let i = 0; i < blocks; i++) data.fill(i, offset + i * unit, offset + (i + 1) * unit)
  return data
}

test('project pose indices share unchanged blocks and recover exact source bytes after reopen', async t => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-poses-')))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const scratch = await fs.mkdtemp(join(root, 'scratch-'))
  const storage = new PoseStorage(), signal = new AbortController().signal
  const a = pose(0), b = pose(32), small = pose(0, 1)
  await assert.rejects(storage.put(root, 'a.glb', a, false, signal), /16 MiB/)
  await storage.put(root, 'small.glb', small, false, signal)
  assert.equal(await materializePose(root, 'small.glb', scratch, signal), join(root, 'small.glb'))
  for (const [name, bytes] of [['a.glb', a], ['b.glb', b]]) {
    const hash = await storage.put(root, name, bytes, true, signal)
    assert.equal(hash, createHash('sha256').update(bytes).digest('hex'))
    const file = await materializePose(root, name, scratch, signal)
    assert.ok((await fs.readFile(file)).equals(bytes))
  }
  assert.equal((await fs.readdir(root)).filter(name => name.endsWith('.block')).length, 18)
  const index = JSON.parse(await fs.readFile(join(root, 'a.glb.pose')))
  await fs.appendFile(join(root, index.parts[0] + '.block'), 'changed')
  await assert.rejects(materializePose(root, 'a.glb', scratch, signal), /changed/)
  await assert.rejects(materializePose(root, 'b.glb', scratch, AbortSignal.abort()), /abort/i)
  index.parts[0] = '../other'
  await fs.writeFile(join(root, 'a.glb.pose'), JSON.stringify(index))
  await assert.rejects(materializePose(root, 'a.glb', scratch, signal), /identifier/)
  b.writeUInt32LE(0, 16)
  await assert.rejects(storage.put(root, 'bad.glb', b, true, signal), /GLB 2/)
})
