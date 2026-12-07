const { randomUUID } = require('node:crypto')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { pipeline } = require('node:stream/promises')
const { readArtifact } = require('./artifact.cjs')

/** On explicit approval only, give Electron's native updater a one-use local
 * feed over the already verified open ZIP. Squirrel verifies the platform
 * signature and replaces the app. The caller owns the file handle. */
async function installMacUpdate(updater, file, release, signal) {
  const token = '/' + randomUUID()
  let host = ''
  const server = createServer((request, response) => {
    if (request.method !== 'GET' || request.headers.host !== host) {
      response.writeHead(404).end()
    } else if (request.url === token) {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify({ url: 'http://' + host + token + '/editor.zip', name: release.version,
        size: release.artifact.size }))
    } else if (request.url === token + '/editor.zip') {
      response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': release.artifact.size })
      void pipeline(readArtifact(file, signal), response).catch(() => response.destroy())
    } else response.writeHead(404).end()
  })
  try {
    const listening = once(server, 'listening', { signal })
    server.listen(0, '127.0.0.1')
    await listening
    host = '127.0.0.1:' + server.address().port
    updater.setFeedURL({ url: 'http://' + host + token })
    const staged = new AbortController()
    const cancel = () => staged.abort(signal.reason)
    const unavailable = () => staged.abort(new Error('macOS could not stage this update.'))
    signal.addEventListener('abort', cancel, { once: true })
    updater.once('update-not-available', unavailable)
    try {
      signal.throwIfAborted()
      const ready = once(updater, 'update-downloaded', { signal: staged.signal })
      try { updater.checkForUpdates() }
      catch (error) { staged.abort(error) }
      await ready
      updater.quitAndInstall()
    } finally {
      signal.removeEventListener('abort', cancel)
      updater.removeListener('update-not-available', unavailable)
    }
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

module.exports = { installMacUpdate }
