const { createHash } = require('node:crypto')
const { ipcMain } = require('electron')
const { GameCheckpointFiles, checkpointKeyParts } = require('./checkpointFile.cjs')

/** Bind checkpoint commands to the verified top frame in one native window.
 * The renderer supplies a scoped slot key. The main process owns all paths. */
function registerGameCheckpoints({ window, profile, namespace, allowsUrl, gameIdentity }) {
  const files = new GameCheckpointFiles(profile)
  const contents = window.webContents
  const authorize = (event, key) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame || !event.senderFrame || !allowsUrl(event.senderFrame.url)) {
      throw new Error('This frame cannot access Game checkpoint storage.')
    }
    const [purpose, projectId, gameId] = checkpointKeyParts(key)
    if (purpose !== namespace || gameIdentity && (projectId !== gameId
      || createHash('sha256').update(gameId).digest('hex').slice(0, 20) !== gameIdentity)) {
      throw new Error('This Game checkpoint scope is unavailable.')
    }
  }

  ipcMain.handle('chorono:game-checkpoint-read', (event, key) => {
    authorize(event, key)
    return files.read(key)
  })
  ipcMain.handle('chorono:game-checkpoint-write', (event, key, revision, next) => {
    authorize(event, key)
    if (revision !== null && (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision))) throw new Error('Invalid Game checkpoint revision.')
    return files.compareAndSwap(key, revision, next)
  })
  contents.once('destroyed', () => {
    ipcMain.removeHandler('chorono:game-checkpoint-read')
    ipcMain.removeHandler('chorono:game-checkpoint-write')
  })
}

module.exports = { registerGameCheckpoints }
