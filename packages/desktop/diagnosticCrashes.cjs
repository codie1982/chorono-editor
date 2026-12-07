const { randomUUID } = require('node:crypto')
const { readFileSync, renameSync, rmSync, statSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const sites = new Set(['desktop.renderer-exit', 'desktop.gpu-exit', 'desktop.child-exit', 'desktop.main-error', 'desktop.host-error'])
const reasons = new Set(['abnormal-exit', 'crashed', 'oom', 'launch-failed', 'integrity-failure', 'memory-eviction'])
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const limit = 12

/** Own a small local spill file for Electron faults while a renderer has
 * confirmed current diagnostic consent. Keep only static sites and random
 * handoff IDs; the grant is checked again before transferring pending entries. */
class DesktopCrashSpool {
  #generation = null
  #file

  constructor(profile) { this.#file = join(profile, 'diagnostic-crashes.v1.json') }

  /** Return only current-grant entries; a revoked or replaced grant drops them. */
  synchronize(generation) {
    if (generation !== null && (typeof generation !== 'string' || !uuid.test(generation))) return []
    this.#generation = generation
    const pending = this.#read()
    if (generation && pending?.generation === generation) return pending.items
    this.#write([])
    return []
  }

  /** Append a fixed fault site synchronously, including in an exception monitor. */
  record(site) {
    if (!this.#generation || !sites.has(site)) return
    const pending = this.#read()
    const items = pending?.generation === this.#generation ? pending.items : []
    this.#write([...items, { id: randomUUID(), site }].slice(-limit))
  }

  /** Retire a single entry only after the renderer reports durable enqueue. */
  acknowledge(generation, id) {
    if (!generation || generation !== this.#generation || typeof id !== 'string' || !uuid.test(id)) return
    const pending = this.#read()
    if (pending?.generation === generation) this.#write(pending.items.filter(item => item.id !== id))
  }

  /** Reject oversized or malformed spill files without forwarding their data. */
  #read() {
    try {
      if (statSync(this.#file).size > 4096) return undefined
      const { generation, items } = JSON.parse(readFileSync(this.#file, 'utf8'))
      if (typeof generation === 'string' && uuid.test(generation) && Array.isArray(items) && items.length <= limit
        && items.every(item => item && typeof item.id === 'string' && uuid.test(item.id) && sites.has(item.site))) {
        return { generation, items: items.map(({ id, site }) => ({ id, site })) }
      }
    } catch { /* A missing or unavailable file carries no fault data. */ }
  }

  /** Atomically replace the private file. Optional monitoring must never alter app failure handling. */
  #write(items) {
    const temporary = this.#file + '.tmp'
    try {
      if (!items.length) { rmSync(this.#file, { force: true }); return }
      writeFileSync(temporary, JSON.stringify({ generation: this.#generation, items }), { mode: 0o600 })
      renameSync(temporary, this.#file)
    } catch { /* Leave the last complete queue intact. */ }
    finally { try { rmSync(temporary, { force: true }) } catch { /* Best effort. */ } }
  }
}

/** Register one authenticated top-frame bridge and observe packaged Electron
 * process faults. Intentional exits are ignored. The caller owns app lifecycle. */
function registerDesktopCrashes({ app, ipcMain, contents, origin, spool }) {
  ipcMain.handle('chorono:diagnostic-crashes', (event, generation, acknowledged) => {
    const frame = event.senderFrame
    if (event.sender !== contents || !frame || frame !== contents.mainFrame || new URL(frame.url).origin !== origin) return []
    if (acknowledged !== undefined) { spool.acknowledge(generation, acknowledged); return [] }
    return spool.synchronize(generation)
  })
  contents.on('render-process-gone', (_event, details) => {
    if (reasons.has(details.reason)) spool.record('desktop.renderer-exit')
  })
  app.on('child-process-gone', (_event, details) => {
    if (reasons.has(details.reason)) spool.record(details.type === 'GPU' ? 'desktop.gpu-exit' : 'desktop.child-exit')
  })
  process.on('uncaughtExceptionMonitor', () => spool.record('desktop.main-error'))
}

module.exports = { DesktopCrashSpool, registerDesktopCrashes }
