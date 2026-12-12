const { join } = require('node:path')
const { ipcMain, autoUpdater, app } = require('electron')
const { UpdateController } = require('./controller.cjs')
const { UpdateArtifact } = require('./artifact.cjs')

/** Wire a signed production build to its public Server feed. Disable checks
 * in development and smoke profiles. Only the main editor frame can invoke
 * these commands, and the renderer never supplies URLs, files or credentials. */
function registerUpdates({ window, origin, profile, renderBusy, exampleBusy = () => false, runtime }) {
  const contents = window.webContents
  const logError = error => console.error('Native updater:', error.message)
  if (runtime.mac) autoUpdater.on('error', logError)
  const controller = new UpdateController({
    version: app.getVersion(), feed: runtime.feed,
    artifact: new UpdateArtifact(join(profile, 'updates'), runtime.target === 'linux-x64' ? 'deb' : 'zip'),
    install: runtime.install,
    guard: () => {
      if (renderBusy()) throw new Error('Finish or cancel the current render or export before restarting.')
      if (exampleBusy()) throw new Error('Wait for the animation example to open before restarting.')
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
    if (runtime.mac) autoUpdater.removeListener('error', logError)
    clearInterval(interval)
    ipcMain.removeHandler('chorono:updates')
  })
  return {
    isInstalling: () => controller.status.phase === 'installing',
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
