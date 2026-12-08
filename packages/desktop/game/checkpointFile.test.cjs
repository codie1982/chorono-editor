const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const io = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { GameCheckpointFiles } = require('./checkpointFile.cjs')

const key = 'player:valley:valley:main'
const headName = `${createHash('sha256').update(key).digest('hex')}.json`

/** Generate independent bytes in the public on-disk checkpoint format. */
function envelope(generation, tick) {
  const payload = JSON.stringify({ version: 1, gameId: 'valley', levelId: 'bridge', spawnId: 'west', tick, progress: {}, consumed: [] })
  return { version: 1, generation, bytes: Buffer.byteLength(payload), payload,
    checksum: createHash('sha256').update(JSON.stringify([key, generation, payload])).digest('hex') }
}

/** Simulate the renderer's reservation followed by its verified publication. */
async function prepareWrite(files, tick) {
  const before = await files.read(key)
  const issuedGeneration = (before.record?.issuedGeneration ?? 0) + 1
  assert.equal(await files.compareAndSwap(key, before.revision,
    { ...before.record, issuedGeneration, committedGeneration: before.record?.committedGeneration ?? 0 }), true)
  const { record, revision } = await files.read(key)
  return { revision, next: { issuedGeneration, committedGeneration: issuedGeneration,
    current: envelope(issuedGeneration, tick), ...(record?.current && { backup: record.current }) } }
}

test('fsync and rename publish a committed generation and retain a verified previous file', async t => {
  const profile = await io.mkdtemp(join(tmpdir(), 'chorono-checkpoint-atomic-'))
  t.after(() => io.rm(profile, { recursive: true, force: true }))
  const files = new GameCheckpointFiles(profile)
  const first = await prepareWrite(files, 60)
  assert.equal(await files.compareAndSwap(key, first.revision, first.next), true)
  const second = await prepareWrite(files, 120)
  assert.equal(await files.compareAndSwap(key, second.revision, second.next), true)
  assert.equal(await files.compareAndSwap(key, first.revision, first.next), false)
  assert.deepEqual((await new GameCheckpointFiles(profile).read(key)).record, second.next)

  const dir = join(profile, 'Game Checkpoints')
  const head = join(dir, headName)
  const damaged = '{"committedGeneration":'
  await io.writeFile(head, damaged)
  const restarted = new GameCheckpointFiles(profile)
  const recovery = await restarted.read(key)
  assert.deepEqual(recovery.record, { issuedGeneration: 2, committedGeneration: 2, backup: first.next.current })
  assert.equal(await restarted.compareAndSwap(key, recovery.revision, { ...recovery.record, issuedGeneration: 3 }), true)
  assert.equal(await io.readFile(head, 'utf8'), damaged)
  const reserved = await restarted.read(key)
  const restored = { committedGeneration: 3, issuedGeneration: 3, current: envelope(3, 60), backup: first.next.current }
  assert.equal(await restarted.compareAndSwap(key, reserved.revision, restored), true)
  assert.deepEqual(JSON.parse(await io.readFile(head, 'utf8')), restored)
  assert.equal((await files.read('player:valley:valley:slot-2')).record, undefined)
  assert.equal((await files.read('preview:valley:valley:main')).record, undefined)
})

test('failed publication keeps the old head, removes staged bytes and rejects stale revisions', async t => {
  const profile = await io.mkdtemp(join(tmpdir(), 'chorono-checkpoint-interruption-'))
  t.after(() => io.rm(profile, { recursive: true, force: true }))
  const files = new GameCheckpointFiles(profile)
  const first = await prepareWrite(files, 60)
  await files.compareAndSwap(key, first.revision, first.next)
  const second = await prepareWrite(files, 120)
  const dir = join(profile, 'Game Checkpoints')
  const head = join(dir, headName)
  const before = await io.readFile(head)
  const rename = io.rename
  io.rename = async (from, to) => {
    if (to === head) throw new Error('interrupted before head publication')
    return rename(from, to)
  }
  try { await assert.rejects(files.compareAndSwap(key, second.revision, second.next), /interrupted before head publication/) }
  finally { io.rename = rename }
  assert.deepEqual(await io.readFile(head), before)
  assert.equal((await io.readdir(dir)).some(name => name.endsWith('.tmp')), false)
  const restarted = new GameCheckpointFiles(profile)
  assert.deepEqual((await restarted.read(key)).record.current, first.next.current)
  assert.equal(await restarted.compareAndSwap(key, second.revision, second.next), false)

  const later = await prepareWrite(restarted, 180)
  const invalid = { ...later.next, current: { ...later.next.current, checksum: '0'.repeat(64) } }
  await assert.rejects(restarted.compareAndSwap(key, later.revision, invalid), /checksum/)
  assert.equal(await restarted.compareAndSwap(key, later.revision, later.next), true)
  assert.deepEqual((await restarted.read(key)).record, later.next)
})
