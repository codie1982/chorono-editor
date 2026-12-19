const { test } = require('node:test')
const assert = require('node:assert/strict')
const { capacity } = require('../capacity.cjs')
const { pressureMonitor, waitForMemory, renderThreads } = require('../pressure.cjs')
const { limitsFor } = require('../../../../src/lib/resources/modelProfiles.cjs')
const GiB = 1024 ** 3

test('folder budgets preserve free space and account for outstanding work', () => {
  const disk = { blocks: 100, bavail: 30, bsize: GiB }
  assert.equal(capacity(disk, false).maxOutputBytes, 4 * GiB)
  assert.equal(capacity(disk, true).maxOutputBytes, 20 * GiB)
  assert.equal(capacity(disk, true, 5 * GiB).maxOutputBytes, 16 * GiB)
  assert.equal(capacity(disk, true, 26 * GiB).maxSourceBytes, 0)
  assert.throws(() => capacity({ ...disk, bavail: NaN }, true))
  assert.equal(limitsFor(4, 'studio').folderInput, 64 * 1024 ** 2)
  assert.equal(limitsFor(8, 'auto').folderInput, 320 * 1024 ** 2)
})

test('pressure is immediate, but recovery takes three consecutive healthy readings', () => {
  const sample = pressureMonitor()
  assert.equal(sample({ free: 1, fileBacked: 25, total: 100 }), 'normal')
  assert.equal(sample({ free: 11, total: 100 }), 'elevated')
  assert.equal(sample({ free: 3, total: 100 }), 'critical')
  for (const expected of ['critical', 'critical', 'normal'])
    assert.equal(sample({ free: 30, total: 100 }), expected)
  assert.equal(renderThreads(0, 'elevated', 8), 3)
  assert.equal(renderThreads(7, 'critical', 8), 7)
  assert.equal(renderThreads(0, 'normal', 8), 0)
})

test('frame boundary pauses resume, cancel or leave a retryable failure', async () => {
  const controller = new AbortController()
  let pauses = 0
  await waitForMemory(controller.signal, () => pauses < 2 ? 'critical' : 'normal', async () => pauses++)
  assert.equal(pauses, 2)
  await assert.rejects(waitForMemory(controller.signal, () => 'critical', async () => {}), /retry/)
  await assert.rejects(waitForMemory(controller.signal, () => 'critical', async () => controller.abort()), /abort/i)
})

test('parallel admissions serialize per broker, count one disk, and recover from rejection', async () => {
  const { RenderAdmission } = require('../../render/admission.cjs')
  const queue = new RenderAdmission(async path => path === 'secondary' ? 2 : 1,
    async (_, __, held) => ({ maxOutputBytes: 90 - held }))
  const active = new Map()
  const admit = (root, bytes) => queue.run(async () => {
    const limits = await queue.capacity(root, true, active, state => state)
    if (limits.maxOutputBytes < bytes) throw Error('capacity')
    active.set(root, { volume: limits.device, state: bytes })
  })
  const results = await Promise.allSettled([admit('a', 50), admit('b', 50), admit('secondary', 90)])
  assert.deepEqual(results.map(item => item.status), ['fulfilled','rejected','fulfilled'])
  active.delete('a')
  await admit('b', 50)
})
