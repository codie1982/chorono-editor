const { randomBytes, randomUUID } = require('node:crypto')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { readBounded, writeAtomic } = require('../project/files.cjs')
const { production } = require('./account.cjs')
const { browserReceipt } = require('./receipt-browser.cjs')

const endpoint = new URL('/api/v1/editor/launch', production.api).href
const key = /^[A-Za-z0-9_-]{43}$/
const processLaunchId = randomUUID()

/** Load only the small profile-local receipt. An unreadable profile is left intact. */
async function readReceipt(file) {
  try {
    const receipt = JSON.parse(await readBounded(file, 2048))
    if (!key.test(receipt.installation) || !(receipt.code === null || key.test(receipt.code))) throw Error('Invalid receipt')
    return receipt
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

/** Own one optional, account-independent report per process. A fresh build can
 * ask the default browser once for a matching receipt. Later runs reuse the
 * local random profile secret, independent of the hardware and Hub identity.
 * Keep the UUID stable across retries and renderer recreation. */
function createDownloadLaunch({ profile, version, target, openBrowser, fetcher = fetch,
  receive = browserReceipt, launchId = processLaunchId, pause = delay }) {
  const file = join(profile, 'chorono-download-receipt')
  let pending, done = false

  /** Persist the binding before submitting, including a missing-cookie result.
   * Delayed log delivery, offline runs and transient HTTP failures are retried
   * with the original event ID. No request holds up the Editor window. */
  async function report(signal) {
    let receipt = await readReceipt(file)
    signal.throwIfAborted()
    if (receipt?.version !== version || receipt?.target !== target) {
      const code = await receive({ target, version, openBrowser, signal })
      signal.throwIfAborted()
      receipt = { target, version, code, installation: receipt?.installation ?? randomBytes(32).toString('base64url') }
      await writeAtomic(file, JSON.stringify(receipt), { canPublish: () => !signal.aborted })
    }
    if (!receipt.code) return
    const body = JSON.stringify({ target, version, code: receipt.code, installation: receipt.installation, launchId })
    for (const wait of [0, 2000, 10000, 60000]) {
      if (wait) await pause(wait, undefined, { signal, ref: false })
      signal.throwIfAborted()
      try {
        const response = await fetcher(endpoint, {
          method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body,
          signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        })
        await response.body?.cancel()
        if (response.ok || response.status === 400) return
      } catch { signal.throwIfAborted() }
    }
  }

  /** Only the existing usage grant may initiate disk, browser or network work. */
  function setAllowed(enabled) {
    if (!enabled) {
      pending?.controller.abort()
      pending = undefined
      return
    }
    if (done || !['windows-x64', 'linux-x64'].includes(target) || !/^\d+\.\d+\.\d+$/.test(version)) return
    if (pending) return pending.promise
    const controller = new AbortController()
    const promise = report(controller.signal).then(() => {
      if (!controller.signal.aborted) done = true
    }).catch(() => {
      // The browser or local profile may be unavailable. Keep the editor usable.
    }).finally(() => { if (pending?.controller === controller) pending = undefined })
    pending = { controller, promise }
    return promise
  }
  return { setAllowed }
}

module.exports = { createDownloadLaunch }
