const { parseExampleLink } = require('./protocol.cjs')

const attemptLifetime = 2 * 60 * 1000
const maxAttempts = 256
const maxOutstanding = 16

/** Own the primary process launch queue independently of window readiness.
 * Track accepted and terminal attempt IDs for the server's retry lifetime. */
function createExampleLaunchQueue({ accept, notify, report, now = Date.now }) {
  const tracked = new Map()
  const queue = []
  let accepting = 0
  let active = false

  return {
    /** Validate and confirm the handoff before exposing it to the editor. */
    async receive(uri) {
      let request
      try {
        request = parseExampleLink(uri)
        for (const [id, expires] of tracked) if (expires <= now()) tracked.delete(id)
        const { attempt, ...target } = request
        if (attempt && tracked.has(attempt)) return
        if (accepting + queue.length + Number(active) >= maxOutstanding || (attempt && tracked.size >= maxAttempts)) {
          throw new Error('Too many animation examples are waiting to open.')
        }
        if (attempt) {
          tracked.set(attempt, now() + attemptLifetime)
          accepting++
          try {
            if (!await accept(request)) return
          } finally {
            accepting--
          }
        }
        queue.push(target)
        notify()
      } catch (error) {
        if (request?.attempt) tracked.delete(request.attempt)
        report(error)
      }
    },
    /** Claim one request once the renderer is ready and finish it before taking another. */
    take() {
      if (active || !queue.length) return null
      active = true
      return queue.shift()
    },
    finish() { active = false },
    busy() { return active || accepting > 0 || queue.length > 0 },
  }
}

module.exports = { createExampleLaunchQueue }
