const { createDownloadLaunch } = require('./download-launch.cjs')
const { updateTarget } = require('../updates/targets.cjs')

/** Report a packaged build once per account while usage sharing is allowed.
 * A restored session and the renderer's preference may arrive in either order. */
function createLaunchReporter(account, version, desktop) {
  const target = updateTarget(process.platform, process.arch)
  const download = desktop && createDownloadLaunch({ ...desktop, target, version })
  let allowed = false, pending
  const sent = new Set()

  /** Cancel on revocation or account change. A token refresh is not a new launch. */
  function accountChanged() {
    const owner = allowed && account.state().profile?.id
    if (pending && pending.owner !== owner) {
      pending.controller.abort()
      pending = undefined
    }
    if (!owner || !target || !version || pending || sent.has(owner)) return
    const controller = new AbortController()
    pending = { owner, controller }
    void account.request('/launch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, target }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    }, owner).then(response => {
      if (response.ok) sent.add(owner)
      return response.body?.cancel()
    }).catch(() => {
      // Leave sign-in and project sync available when reporting is offline.
    }).finally(() => {
      if (pending?.controller === controller) pending = undefined
    })
  }

  return {
    accountChanged,
    setAllowed(value, matching = false) {
      allowed = value === true
      void download?.setAllowed(allowed && matching === true)
      accountChanged()
    },
  }
}

module.exports = { createLaunchReporter }
