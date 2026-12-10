/** Own exactly one detection/download or install operation for the app
 * lifetime. A cold launch may install a previously verified package before a
 * workspace exists. An open workspace goes through its save-and-restart flow. */
class UpdateController {
  #feed
  #artifact
  #install
  #guard
  #notify
  #status
  #release
  #checking
  #lifecycle = new AbortController()

  constructor({ version, feed, artifact, install, guard, notify }) {
    this.#status = { version, phase: feed ? 'idle' : 'disabled' }
    this.#feed = feed
    this.#artifact = artifact
    this.#install = install
    this.#guard = guard
    this.#notify = notify
  }

  /** Return public state without filesystem paths, URLs or signing material. */
  get status() { return { ...this.#status } }

  /** Coalesce manual and scheduled checks. A transport failure preserves
   * cached bytes for a later retry, while a valid withdrawal clears them. */
  check({ cachedOnly = false } = {}) {
    if (!this.#feed || this.#status.phase === 'installing' || this.#lifecycle.signal.aborted) return
    if (!this.#checking) {
      this.#checking = this.#check(cachedOnly).catch(error => {
        if (!this.#lifecycle.signal.aborted) this.#publish('error', { message: error.message })
      }).finally(() => { this.#checking = undefined })
    }
    return this.#checking
  }

  /** Resolve the current offer. The startup path leaves new downloads to the background. */
  async #check(cachedOnly) {
    this.#publish('checking')
    const signal = this.#lifecycle.signal
    this.#release = await this.#feed(signal)
    if (!this.#release) {
      await this.#artifact.clear()
      this.#publish('current')
      return
    }
    const { version, notes, artifact } = this.#release
    if (cachedOnly) {
      const file = await this.#artifact.verified(artifact, signal)
      if (!file) { this.#publish('idle'); return }
      await file.close()
      this.#publish('ready', { latest: version, notes, size: artifact.size })
      return
    }
    this.#publish('downloading', { latest: version, notes, received: 0, size: artifact.size })
    await this.#artifact.prepare(artifact, signal, received => {
      this.#publish('downloading', { latest: version, notes, received, size: artifact.size })
    })
    this.#publish('ready', { latest: version, notes, size: artifact.size })
  }

  /** Install a prepared offer before the first editor window loads. Offline,
   * withdrawn and failed updates leave the current version free to launch. */
  async installPendingOnLaunch() {
    if (!this.#feed || !await this.#artifact.hasPending()) return false
    await this.check({ cachedOnly: true })
    if (this.#status.phase !== 'ready') return false
    await this.install(this.#status.latest)
    return this.#status.phase === 'installing'
  }

  /** Recheck the exact offered version and digest before passing an already
   * verified package descriptor to the platform. Failed preflight keeps the app open. */
  async install(expectedVersion) {
    if (this.#status.phase !== 'ready' || this.#release?.version !== expectedVersion ||
        this.#checking || this.#lifecycle.signal.aborted) throw new Error('Wait for a verified update before restarting.')
    const release = this.#release
    const signal = this.#lifecycle.signal
    let file
    this.#publish('installing', { latest: expectedVersion })
    try {
      this.#guard()
      const current = await this.#feed(signal)
      if (!current || current.version !== expectedVersion || current.artifact.sha512 !== release.artifact.sha512 ||
          current.artifact.url !== release.artifact.url || current.artifact.size !== release.artifact.size) {
        await this.#artifact.clear()
        this.#release = null
        throw new Error('This update is no longer offered. Check for updates again.')
      }
      file = await this.#artifact.verified(current.artifact, signal)
      if (!file) {
        this.#release = null
        throw new Error('The cached update could not be verified. Check for updates again.')
      }
      this.#guard()
      await this.#install(file, current, AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)]))
    } catch (error) {
      const message = error.message
      this.#publish(this.#release ? 'ready' : 'error', { latest: this.#release?.version, message })
    } finally { await file?.close().catch(() => undefined) }
  }

  /** Abort network work when the application exits. Partial bytes may resume. */
  dispose() { this.#lifecycle.abort() }

  #publish(phase, extra = {}) {
    this.#status = { version: this.#status.version, phase, ...extra }
    this.#notify(this.status)
  }
}

module.exports = { UpdateController }
