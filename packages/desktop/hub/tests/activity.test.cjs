const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createActivityReporter } = require('../activity.cjs')

function fixture() {
  const calls = []
  const state = { now: 0, focused: true, url: 'http://localhost:8000/editor' }
  const webContents = Object.assign(new EventEmitter(), { getURL: () => state.url, isDestroyed: () => false })
  const window = { webContents, isFocused: () => state.focused, isVisible: () => true, isMinimized: () => false, isDestroyed: () => false }
  const account = {
    state: () => ({ profile: state.owner && { id: state.owner } }),
    async request(path, options, owner) {
      calls.push({ path, options, owner })
      if (state.hold) return new Promise(resolve => options.signal.addEventListener('abort', () => resolve({})))
      return {}
    },
  }
  const reporter = createActivityReporter(account, window, 'http://localhost:8000', () => state.now)
  const mouse = (type = 'mouseDown') => webContents.emit('before-mouse-event', {}, { type, x: 123 })
  const key = repeat => webContents.emit('before-input-event', {}, { type: 'keyDown', key: 'example', isAutoRepeat: repeat })
  return { reporter, calls, state, mouse, key, webContents }
}

test('only consented foreground input reports an empty, owner-bound signal once per minute', async () => {
  const { reporter, calls, state, mouse, key } = fixture()
  mouse()
  reporter.setAllowed(true)
  mouse()
  state.owner = 'alice'
  reporter.accountChanged()
  key(true)
  mouse('mouseMove')
  state.focused = false
  key(false)
  state.focused = true
  state.url = 'https://another.example/'
  mouse()
  state.url = 'http://localhost:8000/home'
  assert.equal(calls.length, 0)
  mouse()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls[0].path, '/activity')
  assert.equal(calls[0].options.method, 'POST')
  assert.deepEqual(Object.keys(calls[0].options).sort(), ['method', 'signal'])
  assert.equal(calls[0].owner, 'alice')
  state.now = 59999
  reporter.accountChanged()
  key(false)
  assert.equal(calls.length, 1)
  state.now++
  key(false)
  assert.equal(calls.length, 2)
  reporter.stop()
})

test('account changes and revoked consent cancel old requests and remove listeners', () => {
  const { reporter, calls, state, mouse, webContents } = fixture()
  Object.assign(state, { owner: 'alice', hold: true })
  reporter.setAllowed(true)
  mouse()
  state.owner = 'bob'
  reporter.accountChanged()
  assert.equal(calls[0].options.signal.aborted, true)
  mouse('mouseWheel')
  assert.equal(calls[1].owner, 'bob')
  reporter.setAllowed(false)
  assert.equal(calls[1].options.signal.aborted, true)
  assert.equal(webContents.listenerCount('before-mouse-event'), 0)
  assert.equal(webContents.listenerCount('before-input-event'), 0)
  mouse()
  assert.equal(calls.length, 2)
})
