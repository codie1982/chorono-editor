const { setTimeout: delay } = require('node:timers/promises')

/** Sample Electron KiB counters. On macOS file-backed pages include
 * reclaimable caches. Never add purgeable pages a second time. Unknown
 * readings leave the launch policy in effect. Three good samples avoid
 * oscillating between levels during decode and cleanup. */
function pressureMonitor() {
  let current = 'normal'
  let recovery = 0
  return function sample(info) {
    const available = info?.free + (info?.fileBacked ?? 0)
    const ratio = available / info?.total
    const next = !(ratio >= 0 && ratio <= 1) ? 'normal'
      : ratio < 0.035 ? 'critical' : ratio < 0.12 ? 'elevated' : 'normal'
    if (next === current || next === 'critical' || current === 'normal' || ++recovery >= 3) {
      current = next
      recovery = 0
    }
    return current
  }
}

let pressure = 'normal'

/** Main-process lifetime follows one editor window. Deliver only a level,
 * never system counters. Reloaded renderers get a fresh initial sample. */
function watchPressure(contents, allowed) {
  const sample = pressureMonitor()
  function update(initial = false) {
    if (contents.isDestroyed()) return
    let info
    try { info = process.getSystemMemoryInfo() } catch { /* Unsupported host. */ }
    const next = sample(info)
    const changed = next !== pressure
    pressure = next
    if ((changed || initial) && allowed(contents.getURL())) contents.send('chorono:pressure', pressure)
  }
  const timer = setInterval(update, 2000)
  timer.unref()
  contents.on('did-finish-load', () => update(true))
  contents.once('destroyed', () => { clearInterval(timer); pressure = 'normal' })
}

/** Pause only between frames. Allow cancellation throughout and leave a
 * retryable job after one minute instead of blocking the serial queue forever. */
async function waitForMemory(signal, level = () => pressure, sleep = delay) {
  for (let retry = 0; level() === 'critical'; retry++) {
    signal.throwIfAborted()
    if (retry === 30) throw Error('Memory remains critical. Free memory and retry the saved job.')
    await sleep(2000, undefined, { signal })
  }
}
/**
 * Reduce automatic CPU parallelism only between frames. Preserve explicit
 * thread counts and the native auto policy when there is no pressure.
 */
function renderThreads(requested, level = pressure, cores = require('node:os').availableParallelism()) {
  if (requested || level === 'normal') return requested
  return level === 'critical' ? 1 : Math.max(1, Math.floor((cores - 2) / 2))
}

module.exports = { renderThreads, pressureMonitor, watchPressure, waitForMemory, level: () => pressure }
