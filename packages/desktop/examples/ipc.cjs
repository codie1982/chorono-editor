const { ipcMain } = require('electron')

/** Allow example operations only from the packaged editor's own main frame.
 * Detached panels receive no project data, URL selection or filesystem access. */
function registerExamples({ window, origin, catalog, launches }) {
  const contents = window.webContents
  const commands = {
    list: page => catalog.list(page),
    inspect: (collection, slug) => catalog.inspect(collection, slug),
    load: target => catalog.load(target),
    take: () => launches.take(),
    finish: () => launches.finish(),
  }
  ipcMain.handle('chorono:examples', (event, command, ...args) => {
    const frame = event.senderFrame
    if (!frame || event.sender !== contents || frame !== contents.mainFrame || new URL(frame.url).origin !== origin
        || !Object.hasOwn(commands, command)) throw new Error('Unknown animation example command.')
    return commands[command](...args)
  })
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) launches.finish()
  })
  contents.on('render-process-gone', () => launches.finish())
  window.once('closed', () => ipcMain.removeHandler('chorono:examples'))
}

module.exports = { registerExamples }
