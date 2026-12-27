const { BrowserWindow } = require('electron')
const { join } = require('node:path')

/** One sandbox per ordered GPU job or one independent conversion. Only
 * one request may be in flight. An ordered renderer parks its finish reply
 * until the next pose or disposal, without retaining asset authority. */
class CaptureSession {
  #window
  #active
  #waiting
  #closed = false
  #channels = []

  /** Start on the first request. Never share IPC handlers between windows. */
  #start(runtime) {
    const window = (this.#window = new BrowserWindow({
      show: false,
      width: 512,
      height: 512,
      webPreferences: {
        preload: join(runtime, 'gpu-preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    }))
    const contents = window.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
    const register = (name, action) => {
      contents.ipc.handle(name, (event, ...args) => {
        if (event.sender !== contents || event.senderFrame !== contents.mainFrame || this.#closed)
          throw Error('Unknown capture window.')
        return action(...args)
      })
      this.#channels.push(name)
    }
    register('cli-load', () => {
      if (!this.#active || this.#active.loaded) throw Error('Duplicate capture load.')
      return this.#load()
    })
    register('cli-asset', (id) => {
      const frame = this.#active
      if (!frame?.loaded || !frame.assets.has(id)) throw Error('Unknown frozen capture asset.')
      frame.signal.throwIfAborted()
      const asset = frame.assets.get(id)
      return frame.readAsset ? frame.readAsset(asset) : asset
    })
    register('cli-write-frame', (index, value) => {
      const frame = this.#active
      const prefix = frame?.input.png ? 'data:image/webp;base64,' : 'data:image/png;base64,'
      if (
        !frame?.loaded ||
        index !== 0 ||
        frame.png ||
        typeof value !== 'string' ||
        !value.startsWith(prefix) ||
        value.length > 48 * 1024 ** 2
      )
        throw Error('Invalid GPU frame.')
      frame.png = Buffer.from(value.slice(prefix.length), 'base64')
    })
    register('cli-finish', (backend) => {
      const frame = this.#active
      if (!frame?.png) throw Error('GPU capture did not return a frame.')
      // Install the waiter before the host can submit or dispose. A
      // separate load after finish could race removal of the IPC handlers.
      const next = frame.input.inkStep
        ? new Promise((resolve) => { this.#waiting = resolve })
        : null
      this.#active = undefined
      frame.resolve({ png: frame.png, backend })
      return next
    })
    register('cli-error', (message) => this.dispose(new Error(String(message).slice(0, 3000))))
    contents.once('render-process-gone', (_event, details) =>
      this.dispose(Error(`GPU capture stopped (${details.reason}).`)),
    )
    window.once('closed', () => this.dispose(Error('GPU capture window closed.')))
    window.loadFile(join(runtime, 'gpu.html')).catch((error) => this.dispose(error))
  }

  /** Grant exactly one load of the active pose. */
  #load() {
    this.#active.loaded = true
    return this.#active.input
  }

  /** Borrow source bytes until finish or cancellation. The timeout of a
   * completed request must never abort the next frame. */
  async capture(runtime, input, signal, readAsset) {
    signal.throwIfAborted()
    if (this.#closed || this.#active) throw Error('Capture session is closed or busy.')
    const assets = new Map()
    const source = input.source && {
      ...input.source,
      memoryBytes: require('node:os').totalmem(),
      assets: input.source.assets.map(({ bytes, ...asset }) => {
        if (assets.has(asset.id) || (!bytes && !readAsset)) throw Error('Invalid frozen capture asset.')
        assets.set(asset.id, readAsset ? asset : bytes)
        return asset
      }),
    }
    const abort = () => this.dispose(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    try {
      return await new Promise((resolve, reject) => {
        this.#active = {
          resolve,
          reject,
          input: source ? { ...input, source } : input,
          signal,
          assets,
          readAsset,
        }
        if (!this.#window) this.#start(runtime)
        if (this.#waiting) {
          const send = this.#waiting
          this.#waiting = undefined
          send(this.#load())
        }
      })
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  /** End a job, unblock outstanding IPC and drop every source reference. */
  dispose(error = Error('Capture session closed.')) {
    if (this.#closed) return
    this.#closed = true
    this.#active?.reject(error)
    this.#active = undefined
    this.#waiting?.(null)
    this.#waiting = undefined
    if (this.#window && !this.#window.isDestroyed()) {
      for (const name of this.#channels) this.#window.webContents.ipc.removeHandler(name)
      this.#window.destroy()
    }
  }
}

/** Independent PNG conversions and stills never inherit video history. */
async function captureFrame(runtime, input, signal, readAsset) {
  const session = new CaptureSession()
  try {
    return await session.capture(runtime, input, signal, readAsset)
  } finally {
    session.dispose()
  }
}

module.exports = { captureFrame, CaptureSession }
