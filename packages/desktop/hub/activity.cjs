/** A foreground interaction can emit one empty, authenticated request per
 * minute. The server timestamps it. No timer, input data or offline backlog. */
function createActivityReporter(account, window, origin, now = () => performance.now()) {
  const contents = window.webContents
  let owner, pending
  let allowed = false
  let nextAt = 0

  function accountChanged() {
    const current = allowed && account.state().profile?.id
    if (current === owner) return
    pending?.abort()
    pending = undefined
    owner = current
    nextAt = 0
  }

  async function report() {
    if (!owner || pending || now() < nextAt || window.isDestroyed() || !window.isFocused() ||
        !window.isVisible() || window.isMinimized() || contents.isDestroyed()) return
    const controller = new AbortController()
    try {
      if (new URL(contents.getURL()).origin !== origin) return
      pending = controller
      nextAt = now() + 60_000
      const response = await account.request('/activity', {
        method: 'POST', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      }, owner)
      await response.body?.cancel()
    } catch {
      // Reporting is best-effort. Only a new foreground action can retry.
    } finally {
      if (pending === controller) pending = undefined
    }
  }

  function keyboard(_event, input) {
    if (input.type === 'keyDown' && !input.isAutoRepeat) void report()
  }
  function mouse(_event, input) {
    if (input.type === 'mouseDown' || input.type === 'mouseWheel') void report()
  }
  function setAllowed(value) {
    if (allowed === value) return
    allowed = value === true
    accountChanged()
    if (allowed) {
      contents.on('before-input-event', keyboard)
      contents.on('before-mouse-event', mouse)
    } else {
      contents.off('before-input-event', keyboard)
      contents.off('before-mouse-event', mouse)
    }
  }
  return { accountChanged, setAllowed, stop: () => setAllowed(false) }
}

module.exports = { createActivityReporter }
