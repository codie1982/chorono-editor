const { generateKeyPairSync, createPrivateKey, createPublicKey, randomUUID, sign } = require('node:crypto')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { writeAtomic } = require('../project/files.cjs')
const { production } = require('./account.cjs')

const lifetime = 30 * 86400000

/** Editor main owns the signing key and submission identity. Only explicit
 * preference changes enter the spool. No earlier choices are inferred on boot.
 * An encrypted, profile-local key is independent of physical hardware. */
function createChoiceQueue({ profile, safeStorage, account, appVersion, fetcher = fetch }) {
  const file = join(profile, 'chorono-choice-receipts')
  let data, timer, stopped = false, delay = 10000, sending = false
  let disk = Promise.resolve()
  let persistent = false
  const controller = new AbortController()
  const secure = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text'

  /** Serialize only local mutations. A slow network cannot block revocation. */
  function mutate(action) {
    const result = disk.then(async () => {
      if (!data) {
        // A host without a usable OS vault may keep a per-run key in memory.
        // Never fall back to a plaintext key or replace a locked vault.
        try {
          persistent = secure()
          if (persistent) data = JSON.parse(safeStorage.decryptString(await readFile(file)))
        } catch (error) {
          if (error.code !== 'ENOENT') persistent = false
        }
        data ??= { key: null, pending: [] }
      }
      const next = { key: data.key, pending: data.pending.filter(item => Date.parse(item.body.decidedAt) > Date.now() - lifetime) }
      action(next)
      if (next.key && persistent && secure()) await writeAtomic(file, safeStorage.encryptString(JSON.stringify(next)))
      data = next
    })
    disk = result.catch(() => {})
    return result
  }

  /** Deferred account choices can only travel with that user's verified session. */
  function eligible(item) {
    return (!item.owner || item.owner === account.state().profile?.id) && Date.parse(item.body.decidedAt) > Date.now() - lifetime
  }

  /** A retry always submits the original signed payload to the original account.
   * A guest receipt stays unassigned even when a different account signs in. */
  async function flush() {
    if (sending || stopped) return
    sending = true
    clearTimeout(timer)
    try {
      await disk
      for (;;) {
        const item = data?.pending.find(eligible)
        if (!item || stopped) break
        const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item.body),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]), redirect: 'error' }
        const response = item.owner ? await account.request('/decisions', options, item.owner)
          : await fetcher(production.auth + '/decisions', options)
        await response.body?.cancel()
        if (!response.ok && ![400, 409, 413, 415].includes(response.status)) throw new Error('Retry later')
        await mutate(state => { state.pending = state.pending.filter(row => row.body.eventId !== item.body.eventId) })
        delay = 10000
      }
    } catch {
      delay = Math.min(600000, delay * 2)
    } finally {
      sending = false
      if (!stopped && data?.pending.some(eligible)) {
        timer = setTimeout(flush, delay)
        timer.unref()
      }
    }
  }

  /** Accept only named decisions, without renderer-controlled identifiers or metadata. */
  async function record(slug, decision) {
    if (stopped || !['editor-analytics', 'editor-diagnostics'].includes(slug) ||
      !['allowed', 'denied', 'dismissed'].includes(decision)) return false
    const owner = account.state().profile?.id ?? ''
    const eventId = randomUUID()
    const decidedAt = new Date().toISOString()
    await mutate(state => {
      if (!state.key) state.key = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' })
      const privateKey = createPrivateKey(state.key)
      const publicKey = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64url')
      const runtime = slug === 'editor-analytics' && decision === 'allowed' ? { platform: process.platform, arch: process.arch } : {}
      const body = { slug, version: '1', eventId, decision, decidedAt, appVersion, publicKey, ...runtime }
      const payload = JSON.stringify(['chorono-choice', slug, body.version, eventId, decision, decidedAt, appVersion,
        runtime.platform ?? '', runtime.arch ?? '', owner])
      body.signature = sign(null, Buffer.from(payload), privateKey).toString('base64url')
      state.pending.push({ owner, body })
      state.pending = state.pending.slice(-128)
    })
    void flush()
    return true
  }

  return {
    record, flush,
    start() { void mutate(() => {}).then(flush).catch(() => {}) },
    stop() { stopped = true; clearTimeout(timer); controller.abort() },
  }
}
module.exports = { createChoiceQueue }
