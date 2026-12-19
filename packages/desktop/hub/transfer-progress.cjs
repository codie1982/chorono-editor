const { captureSession } = require('./transfer-files.cjs')

/** Own the current login's progress in Electron main. A renderer may go away
 * between any two events, so publish complete snapshots and permit re-reading.
 * Retain at most five finished transfers and never retain file bodies or hashes. */
function createTransferProgress(account, send) {
  const records = new Map()

  /** Read only the caller's current generation, even on same-account login. */
  function list(owner) {
    const session = captureSession(account, owner)
    return [...records.values()].filter(row => row.session.owner === owner && row.session.epoch === session.epoch)
      .map(row => row.value)
  }

  /** Losing a renderer cannot turn a successful write into a failed transfer. */
  function publish(owner) {
    try { send({ owner, items: list(owner) }) } catch { /* Session or window closed. */ }
  }

  /** Drop private paths on sign-out, superseded login or shutdown. */
  function invalidate(all) {
    for (const [token, row] of records) {
      try { row.session.check(); if (!all) continue } catch { /* Login expired. */ }
      records.delete(token)
      publish(row.session.owner)
    }
  }

  /** Acknowledging a terminal result never cancels an active transfer. */
  function dismiss(owner, token) {
    const row = records.get(token)
    if (row && row.session.owner === owner && row.value.status !== 'running') {
      row.session.check()
      records.delete(token)
      publish(owner)
    }
  }

  /** Track only the explicitly selected files. Received bytes include the
   * current stream. Count and bytes advance only after verified publication. */
  function begin(token, plan, files) {
    const { session, name, projectId, root } = plan
    const totalBytes = files.some(file => file.info.size == null) ? null :
      files.reduce((sum, file) => sum + file.info.size, 0)
    const row = { session, value: { token, projectId, name, destination: root, status: 'running',
      total: files.length, totalBytes, count: 0, bytes: 0, received: 0, path: '' } }
    records.set(token, row)
    publish(session.owner)
    let last = -Infinity

    /** Limit stream IPC to ten updates per second. File and state changes
     * always flush, and a remount can read the latest byte count immediately. */
    function update(fields, streaming = false) {
      if (!records.has(token)) return
      try { session.check() } catch { records.delete(token); return }
      row.value = { ...row.value, ...fields }
      if (streaming) {
        const now = performance.now()
        if (now - last < 100) return
        last = now
      }
      publish(session.owner)
    }
    return {
      start(path) { last = -Infinity; update({ path }) },
      receive(size) { update({ received: row.value.bytes + size }, true) },
      saved(count, bytes) { update({ count, bytes, received: bytes, path: '' }) },
      finish(status) {
        if (!records.has(token)) return
        const previous = [...records].filter(([, entry]) => entry.value.status !== 'running')
        if (previous.length >= 5) records.delete(previous[0][0])
        update({ status, received: row.value.bytes })
      },
    }
  }

  return { begin, list, dismiss, invalidate }
}

module.exports = { createTransferProgress }
