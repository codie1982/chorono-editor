const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

/** Isolate the per-window IPC endpoints. Restore the CJS cache before any
 * asynchronous calls, just as in sequenceDelivery.test.cjs. */
function harness() {
  const handlers = new Map()
  const sender = Object.assign(new EventEmitter(), {
    mainFrame: {},
    setWindowOpenHandler() {},
    ipc: {
      handle: (name, fn) => handlers.set(name, fn),
      removeHandler: (name) => handlers.delete(name),
    },
  })
  /** The host destroys this window once and receives its closed event synchronously. */
  class Window extends EventEmitter {
    webContents = sender
    closed = false
    async loadFile() {}
    isDestroyed() {
      return this.closed
    }
    destroy() {
      this.closed = true
      this.emit('closed')
    }
  }
  const id = require.resolve('electron')
  const moduleId = require.resolve('./capture.cjs')
  const saved = [id, moduleId].map((key) => [key, require.cache[key]])
  try {
    require.cache[id] = { loaded: true, exports: { BrowserWindow: Window } }
    delete require.cache[moduleId]
    const { CaptureSession } = require('./capture.cjs')
    const invoke = (name, ...args) =>
      handlers.get('cli-' + name)({ sender, senderFrame: sender.mainFrame }, ...args)
    return { session: new CaptureSession(), invoke, handlers }
  } finally {
    for (const [key, entry] of saved) {
      if (entry) require.cache[key] = entry
      else delete require.cache[key]
    }
  }
}

/** A reused asset ID must resolve only to bytes from its own active pose. */
function pose(index) {
  return { inkStep: { index }, source: { assets: [{ id: 'mesh', bytes: Buffer.from([index]) }] } }
}

test('finish hands off the next pose without another load and disposal releases the final waiter', async () => {
  const { session, invoke, handlers } = harness()
  const first = new AbortController()
  const result = session.capture('fixture', pose(1), first.signal)
  assert.equal(invoke('load').inkStep.index, 1)
  assert.throws(() => invoke('load'), /Duplicate/)
  assert.deepEqual(invoke('asset', 'mesh'), Buffer.from([1]))
  invoke('write-frame', 0, 'data:image/png;base64,AQ==')
  const next = invoke('finish', { hardware: true })
  assert.throws(() => invoke('asset', 'mesh'), /Unknown/)
  assert.throws(() => invoke('load'), /Duplicate/)
  assert.deepEqual((await result).png, Buffer.from([1]))
  const second = session.capture('fixture', pose(2), new AbortController().signal)
  first.abort()
  assert.equal((await next).inkStep.index, 2)
  assert.deepEqual(invoke('asset', 'mesh'), Buffer.from([2]))
  invoke('write-frame', 0, 'data:image/png;base64,Ag==')
  const last = invoke('finish', {})
  assert.deepEqual((await second).png, Buffer.from([2]))
  session.dispose()
  assert.equal(await last, null)
  assert.equal(handlers.size, 0)
})

test('cancelling the pose handed to a waiting renderer drops that window and its asset reader', async () => {
  const { session, invoke, handlers } = harness()
  const first = session.capture('fixture', pose(0), new AbortController().signal)
  invoke('load')
  invoke('write-frame', 0, 'data:image/png;base64,AA==')
  const next = invoke('finish', {})
  await first
  const abort = new AbortController()
  const second = session.capture('fixture', pose(1), abort.signal)
  assert.equal((await next).inkStep.index, 1)
  abort.abort(new Error('Stopped during handoff'))
  await assert.rejects(second, /Stopped during handoff/)
  assert.equal(handlers.size, 0)
  await assert.rejects(session.capture('fixture', pose(2), new AbortController().signal), /closed/)
})
