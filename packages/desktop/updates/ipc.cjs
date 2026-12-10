const { join } = require('node:path')
const { ipcMain, autoUpdater, app } = require('electron')
const { UpdateController } = require('./controller.cjs')
const { UpdateArtifact } = require('./artifact.cjs')
const { installMacUpdate } = require('./installMacUpdate.cjs')

/** Wire a signed production build to its public Server feed. Disable checks
 * in development and smoke profiles. Only the main editor frame can invoke
 * these commands, and the renderer never supplies URLs, files or credentials. */
function registerUpdates({ window, origin, profile, renderBusy }) {
  const contents = window.webContents
  let trust
  if (app.isPackaged && process.platform === 'darwin' && !process.env.CHORONO_DESKTOP_SMOKE_PORT && process.env.CHORONO_DEV_MODE !== '1') {
    try {
      const config = require('./trust.json')
      if (config.target === 'mac-' + process.arch) trust = config
    }
    catch (error) { if (error.code !== 'MODULE_NOT_FOUND') console.error('Could not load release trust:', error.message) }
  }
  const feed = trust && ((signal) => require('./manifest.cjs').fetchUpdateManifest(
    new URL('/api/v1/editor/updates/' + trust.channel + '/' + trust.target, 'https://api.chorono.com'),
    trust, app.getVersion(), signal))
  const logError = error => console.error('Native updater:', error.message)
  if (feed) autoUpdater.on('error', logError)
  const controller = new UpdateController({
    version: app.getVersion(), feed, artifact: new UpdateArtifact(join(profile, 'updates')),
    install: (file, release, signal) => installMacUpdate(autoUpdater, file, release, signal),
    guard: () => {
      if (renderBusy()) throw new Error('Finish or cancel the current render or export before restarting.')
    },
    notify: state => { if (!contents.isDestroyed()) contents.send('chorono:updates-state', state) },
  })
  const handlers = {
    status: () => controller.status,
    check: () => { void controller.check() },
    install: version => controller.install(version),
  }
  ipcMain.handle('chorono:updates', (event, command, value) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin || !Object.hasOwn(handlers, command))
      throw new Error('Unknown update command.')
    return handlers[command](value)
  })
  let interval
  window.once('closed', () => {
    controller.dispose()
    if (feed) autoUpdater.removeListener('error', logError)
    clearInterval(interval)
    ipcMain.removeHandler('chorono:updates')
  })
  return {
    async installPendingOnLaunch() {
      try { return await controller.installPendingOnLaunch() }
      catch (error) { logError(error); return false }
    },
    startBackgroundChecks() {
      void controller.check()
      interval = setInterval(() => void controller.check(), 4 * 60 * 60_000)
      interval.unref()
    },
    checkFromMenu() {
      contents.send('chorono:updates-manual')
      void controller.check()
    },
  }
}

module.exports = { registerUpdates }
