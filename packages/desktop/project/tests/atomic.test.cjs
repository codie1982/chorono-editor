const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { test } = require('node:test')
const { writeAtomic } = require('../files.cjs')

/** Only replace the disposable test file, preserving any original project. */
async function setup(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'chorono-atomic-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const file = join(root, 'scene.json')
  await fs.writeFile(file, 'previous')
  return { file, root }
}

test('a silent short write never publishes a truncated scene or removes the old one', async t => {
  const { file, root } = await setup(t)
  const write = fs.writeFile
  t.mock.method(fs, 'writeFile', (path, data, options) => write(path, data.slice(0, 1), options))
  await assert.rejects(writeAtomic(file, 'Çizim'), /incomplete/i)
  assert.equal(await fs.readFile(file, 'utf8'), 'previous')
  assert.deepEqual(await fs.readdir(root), ['scene.json'])
})

const { saveSceneCopy } = require('../sceneExport.cjs')

test('standalone scene copy verifies a previous version and protects the project entry', async t => {
  const { file, root } = await setup(t)
  const value = id => JSON.stringify({ composition: { id }, assets: [], layers: [], timelines: [] })
  await assert.rejects(saveSceneCopy(file, value('new')))
  assert.equal(await fs.readFile(file, 'utf8'), 'previous')
  const copy = join(root, 'saved.json')
  await saveSceneCopy(copy, value('one'))
  await saveSceneCopy(copy, value('two'))
  assert.equal(await fs.readFile(copy + '.bak', 'utf8'), value('one'))
  assert.equal(await fs.readFile(copy, 'utf8'), value('two'))
  await assert.rejects(saveSceneCopy(join(root, 'content', 'main.chorono.json'), value('bad')), /separate/)
  await assert.rejects(saveSceneCopy(copy, '{}'), /Invalid/)
  assert.equal(await fs.readFile(copy, 'utf8'), value('two'))
})

test('failure to sync the directory after rename reports a verified publication', { skip: process.platform === 'win32' }, async t => {
  const { file } = await setup(t)
  const open = fs.open
  let warning
  t.mock.method(fs, 'open', async (...args) => {
    const handle = await open(...args)
    if ((await handle.stat()).isDirectory()) handle.sync = async () => { throw new Error('sync unavailable') }
    return handle
  })
  assert.equal(await writeAtomic(file, 'new value', { onSyncError: error => { warning = error.message } }), true)
  assert.equal(warning, 'sync unavailable')
  assert.equal(await fs.readFile(file, 'utf8'), 'new value')
})

test('the commit guard runs after flushing, exclusive conflicts and cancellation keep the previous bytes', async t => {
  const { file, root } = await setup(t)
  const write = fs.writeFile
  let flushed = false
  t.mock.method(fs, 'writeFile', async (path, data, options) => {
    await write(path, data, options)
    flushed = options.flush === true
  })
  assert.equal(await writeAtomic(file, 'Örnek', { canPublish: () => { assert.ok(flushed); return false } }), false)
  await assert.rejects(writeAtomic(file, 'conflict', { exclusive: true }), { code: 'EEXIST' })
  assert.equal(await fs.readFile(file, 'utf8'), 'previous')
  assert.deepEqual(await fs.readdir(root), ['scene.json'])
})
