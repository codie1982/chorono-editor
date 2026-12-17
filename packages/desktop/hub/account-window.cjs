const { randomUUID } = require('node:crypto')

/** Admit only this login page and its own loopback return. The controller
 * validates state and redeems the single-use code separately. */
function allowsLoginNavigation(value, login, redirect) {
  try {
    const next = new URL(value)
    if (next.username || next.password) return false
    return (next.origin === login.origin && next.pathname === '/login' &&
      next.searchParams.get('desktop') === login.searchParams.get('desktop')) ||
      (next.origin === redirect.origin && next.pathname === redirect.pathname)
  } catch { return false }
}

/** Display first-party Web sign-in without any Editor bridge, stored browser
 * cookies or password handling. Each attempt owns a memory-only session.
 * Closing it cancels the pending transaction. The controller aborts its
 * signal on every terminal path, including timeout and successful exchange. */
function openAccountWindow({ BrowserWindow, session, parent }, { url, redirect, signal, cancel }) {
  if (signal.aborted) return
  const login = new URL(url)
  const callback = new URL(redirect)
  if (!(login.origin === 'https://www.chorono.com' ||
      (login.hostname === '127.0.0.1' && login.protocol === 'http:')) ||
      !allowsLoginNavigation(url, login, callback)) throw Error('Invalid Chorono sign-in destination.')
  const isolated = session.fromPartition('chorono-sign-in-' + randomUUID(), { cache: false })
  isolated.setPermissionRequestHandler((_web, _permission, respond) => respond(false))
  isolated.setPermissionCheckHandler(() => false)
  isolated.on('will-download', event => event.preventDefault())
  const window = new BrowserWindow({
    parent, width: 660, height: 800, minWidth: 380, minHeight: 460,
    title: 'Sign in · ' + login.host, autoHideMenuBar: true, backgroundColor: '#0b1220',
    webPreferences: {
      session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false,
      webviewTag: false, devTools: false, disableDialogs: true,
    },
  })
  const contents = window.webContents
  const close = () => { if (!window.isDestroyed()) window.destroy() }
  const fail = () => cancel(Error('Could not open Chorono sign-in. Check your connection and try again.'))
  const restrict = event => {
    if (!event.isMainFrame || !allowsLoginNavigation(event.url, login, callback)) event.preventDefault()
  }
  contents.on('will-frame-navigate', restrict)
  contents.on('will-redirect', restrict)
  contents.on('page-title-updated', event => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') { event.preventDefault(); cancel() }
  })
  contents.once('render-process-gone', fail)
  contents.on('did-fail-load', (_event, code, _reason, _url, main) => {
    if (main && code !== -3 && !signal.aborted) fail()
  })
  signal.addEventListener('abort', close, { once: true })
  window.once('closed', () => {
    signal.removeEventListener('abort', close)
    if (!signal.aborted) cancel()
    void isolated.clearStorageData().catch(() => {})
  })
  void window.loadURL(url).catch(() => { if (!signal.aborted && !window.isDestroyed()) fail() })
}

module.exports = { allowsLoginNavigation, openAccountWindow }
