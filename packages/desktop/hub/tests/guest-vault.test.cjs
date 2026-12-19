const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { desktopAccount } = require('../account.cjs')
const { createChoiceQueue } = require('../choices.cjs')

/** A fresh disposable profile and an instrumented vault. Never uses the OS keychain. */
async function guest(t) {
  const profile = await mkdtemp(join(tmpdir(), 'chorono-guest-'))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const calls = []
  const safeStorage = {
    isEncryptionAvailable() { calls.push('check'); return true },
    encryptString(text) { calls.push('encrypt'); return Buffer.from(text).toString('base64') },
    decryptString(bytes) { calls.push('decrypt'); return Buffer.from(bytes.toString(), 'base64').toString() },
  }
  const account = desktopAccount({ profile, safeStorage })
  t.after(() => account.stop())
  const queue = fetcher => {
    const instance = createChoiceQueue({ profile, safeStorage, account, appVersion: '0.6.3', fetcher })
    t.after(() => instance.stop())
    return instance
  }
  return { profile, account, queue, calls, safeStorage }
}

test('guest startup, status and an empty session never probe the system vault', async t => {
  const { profile, account, queue, calls } = await guest(t)
  await Promise.all([queue().start(), account.restore(), account.restore()])
  assert.equal(account.state().profile, null)
  await writeFile(join(profile, 'chorono-hub-session'), '')
  await desktopAccount({ profile, safeStorage: { isEncryptionAvailable() { calls.push('check') } } }).restore()
  assert.deepEqual(calls, [])
})

test('an encrypted pending decision retries, but a drained queue leaves the guest vault alone', async t => {
  const { profile, queue, calls } = await guest(t)
  const file = join(profile, 'chorono-choice-receipts')
  const sent = []
  const receive = async (_url, options) => {
    sent.push(JSON.parse(options.body))
    return new Response(null, { status: 204 })
  }
  const first = queue(async () => { throw Error('offline') })
  await first.start()
  await first.record('editor-analytics', 'denied')
  first.stop()
  const pending = await readFile(file)
  assert.equal(pending.includes('PRIVATE KEY'), false)
  await queue(receive).start()
  assert.equal(sent.length, 1)
  calls.length = 0
  const fresh = queue(receive)
  await fresh.start()
  assert.deepEqual(calls, [])
  assert.equal(sent.length, 1)
  // An interrupted write can leave an obsolete idle marker. Still retry the original receipt.
  await writeFile(file, pending)
  await queue(receive).start()
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1], sent[0])
})

test('a locked vault leaves the encrypted receipt file untouched', async t => {
  const { profile, queue, safeStorage } = await guest(t)
  const file = join(profile, 'chorono-choice-receipts')
  await writeFile(file, 'locked')
  safeStorage.isEncryptionAvailable = () => false
  const instance = queue(async () => new Response(null, { status: 204 }))
  await instance.start()
  await instance.record('editor-diagnostics', 'dismissed')
  instance.stop()
  assert.equal(await readFile(file, 'utf8'), 'locked')
})
