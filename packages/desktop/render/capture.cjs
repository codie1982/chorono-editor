const { BrowserWindow } = require('electron')
const { join } = require('node:path')

/** Capture a frozen pose or convert a retained PNG in a sandboxed window.
 * Window-scoped channels keep conversions independent of active renders. */
async function captureFrame(runtime, input, signal, readAsset) {
  signal.throwIfAborted()
  const window = new BrowserWindow({ show: false, width: 512, height: 512, webPreferences: {
    preload: join(runtime, 'gpu-preload.cjs'), sandbox: true, contextIsolation: true,
    nodeIntegration: false, backgroundThrottling: false,
  } })
  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  const commands = new Map()
  let abort
  try {
    return await new Promise((resolve, reject) => {
      let png
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      const register = (name, action) => {
        contents.ipc.handle(name, (event, ...args) => {
          if (event.sender !== contents || event.senderFrame !== contents.mainFrame) throw new Error('Unknown capture window.')
          return action(...args)
        })
        commands.set(name, action)
      }
      // Borrow original bytes from the frozen pose only for this window.
      // The viewport requests referenced assets one at a time.
      const assets = new Map()
      const source = input.source && { ...input.source, memoryBytes: require('node:os').totalmem(),
        assets: input.source.assets.map(({ bytes, ...asset }) => {
          if (assets.has(asset.id) || (!bytes && !readAsset)) throw Error('Invalid frozen capture asset.')
          assets.set(asset.id, readAsset ? asset : bytes)
          return asset
        }) }
      register('cli-load', () => source ? { ...input, source } : input)
      register('cli-asset', id => {
        signal.throwIfAborted()
        if (!assets.has(id)) throw Error('Unknown frozen capture asset.')
        return readAsset ? readAsset(assets.get(id)) : assets.get(id)
      })
      register('cli-write-frame', (index, value) => {
        const prefix = input.png ? 'data:image/webp;base64,' : 'data:image/png;base64,'
        if (index !== 0 || png || typeof value !== 'string' || !value.startsWith(prefix) || value.length > 48 * 1024 ** 2)
          throw new Error('Invalid GPU frame.')
        png = Buffer.from(value.slice(prefix.length), 'base64')
      })
      register('cli-finish', backend => {
        if (!png) throw new Error('GPU capture did not return a frame.')
        resolve({ png, backend })
      })
      register('cli-error', message => reject(new Error(String(message).slice(0, 3000))))
      contents.once('render-process-gone', (_event, details) => reject(new Error(`GPU capture stopped (${details.reason}).`)))
      window.once('closed', () => reject(new Error('GPU capture window closed.')))
      window.loadFile(join(runtime, 'gpu.html')).catch(reject)
    })
  } finally {
    signal.removeEventListener('abort', abort)
    if (!window.isDestroyed()) {
      for (const name of commands.keys()) contents.ipc.removeHandler(name)
      window.destroy()
    }
  }
}

module.exports = { captureFrame }
