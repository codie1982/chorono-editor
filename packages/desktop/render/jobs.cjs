const { createHash, randomUUID } = require('node:crypto')
const { mkdir, mkdtemp, readdir, rm, copyFile } = require('node:fs/promises')
const { join } = require('node:path')
const { readBounded, writeAtomic, projectPath } = require('../project/files.cjs')
const { renderFrame } = require('./frameRenderer.cjs')

const manifest = 'render.json'
const MAX_FRAME_SOURCE = 16 * 1024 ** 2
const MAX_SOURCE_BYTES = 2 * 1024 ** 3
const MAX_OUTPUT_BYTES = 4 * 1024 ** 3
const MAX_ACTIVE_JOBS = 8
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** Owns staged sources and an application-wide serial CPU/GPU queue. Each job
 * persists its captured settings and verified frame list in the owning scope. */
class RenderJobs {
  #active = new Map()
  #queue = Promise.resolve()

  constructor(vendor, runtime) {
    this.vendor = vendor
    this.runtime = runtime
  }

  async begin(root, request, environmentFile) {
    if (this.#active.size >= MAX_ACTIVE_JOBS) throw new Error('The render queue is full.')
    const { settings, renderer, frameCount, fps, startMs, revision, environment } = request ?? {}
    this.vendor.assertModelRenderSettings(settings)
    this.vendor.validateRenderer({ renderer, device: settings.device, style: settings.shader === 'pbr' ? 'standard' : 'toon', antiAliasing: settings.antiAliasing })
    this.vendor.frameRate(fps)
    if (!Number.isInteger(frameCount) || frameCount < 1 || frameCount > 1800 || !Number.isFinite(startMs) || startMs < 0 ||
        !Number.isSafeInteger(revision) || revision < 0) throw new Error('Invalid render range or source revision.')
    if (settings.width * settings.height * frameCount * (settings.device === 'cpu' ? 20 : 4) > MAX_OUTPUT_BYTES)
      throw new Error('Estimated frame data exceeds 4 GiB. Reduce the range or resolution.')
    const id = randomUUID()
    const directory = join(root, id)
    const state = { version: 1, id, state: 'preparing', createdAt: new Date().toISOString(),
      settings: { ...settings, renderer, format: 'png' }, fps, startMs, frameCount, revision,
      environment: environment ? this.vendor.validateEnvironment(environment) : null, sourceHashes: [], frames: [], warnings: [] }
    const active = { directory, state, next: 0, bytes: 0, controller: new AbortController(), writing: false }
    this.#active.set(id, active)
    try {
      await mkdir(directory, { mode: 0o700 })
      if (state.environment?.hdrHash) {
        if (!environmentFile) throw new Error('Choose the HDRI file again. Its project asset is missing.')
        await copyFile(environmentFile, join(directory, 'environment.hdr'))
      }
      await this.#save(active)
      return id
    } catch (error) {
      this.#active.delete(id)
      await rm(directory, { recursive: true, force: true })
      throw error
    }
  }

  /** Accept exactly one pose at a time to bound IPC memory and reject reordering. */
  async put(root, id, index, source) {
    const job = this.#owned(root, id)
    const bytes = source instanceof Uint8Array ? Buffer.from(source) : null
    if (job.state.state !== 'preparing' || job.writing || index !== job.next || index >= job.state.frameCount ||
        !bytes || bytes.length < 20 || bytes.length > MAX_FRAME_SOURCE || bytes.toString('ascii', 0, 4) !== 'glTF' ||
        bytes.readUInt32LE(8) !== bytes.length) throw new Error('Expected the next self-contained GLB pose, up to 16 MiB.')
    if (job.bytes + bytes.length > MAX_SOURCE_BYTES) throw new Error('The captured sources exceed 2 GiB.')
    job.writing = true
    try {
      await writeAtomic(this.#source(job, index), bytes)
      job.controller.signal.throwIfAborted()
      job.state.sourceHashes.push(createHash('sha256').update(bytes).digest('hex'))
      job.next++
      job.bytes += bytes.length
    } finally { job.writing = false }
  }

  async submit(root, id) {
    const job = this.#owned(root, id)
    if (job.state.state !== 'preparing' || job.next !== job.state.frameCount) throw new Error('The render has missing source frames.')
    await this.#enqueue(job)
  }

  async list(root) {
    const entries = await readdir(root, { withFileTypes: true })
    const records = await Promise.all(entries.filter(entry => entry.isDirectory() && uuid.test(entry.name)).map(async entry => {
      try { return (await this.#read(root, entry.name)).state } catch { return null }
    }))
    return records.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(({ sourceHashes, frames, ...job }) => ({
      ...job, completed: frames.length, raw: frames.length > 0 && frames.every(frame => frame.raw),
    }))
  }

  async cancel(root, id) {
    const job = this.#owned(root, id)
    job.controller.abort(new Error('Render cancelled.'))
    if (job.state.state === 'preparing') {
      this.#active.delete(id)
      await rm(job.directory, { recursive: true, force: true })
    }
  }

  async retry(root, id) {
    if (this.#active.size >= MAX_ACTIVE_JOBS || this.#active.has(id)) throw new Error('This job is active or the queue is full.')
    const job = await this.#read(root, id)
    if (!['interrupted', 'failed', 'cancelled'].includes(job.state.state)) throw new Error('This job cannot be resumed.')
    for (let i = 0; i < job.state.frameCount; i++) projectPath(job.directory, this.vendor.frameName(i, 'glb'))
    job.controller = new AbortController()
    this.#active.set(id, job)
    await this.#enqueue(job)
  }

  async completed(root, id) {
    const job = await this.#read(root, id)
    if (job.state.state !== 'completed') throw new Error('Finish rendering before exporting this output.')
    return job
  }

  /** Resolve a verified frame from the rendered prefix of a scoped job. */
  async preview(root, id, index) {
    return this.artifact(await this.#read(root, id), index)
  }

  /** Verify the artifact against the accepted frame before handing it to an exporter. */
  async artifact(job, index, raw = false) {
    if (!Number.isInteger(index) || index < 0 || index >= job.state.frames.length) throw new Error('Choose a rendered frame.')
    const record = job.state.frames[index][raw ? 'raw' : 'png']
    if (!record) throw new Error('This renderer did not produce RAW frames.')
    const path = projectPath(job.directory, this.vendor.frameName(index, raw ? 'rgba32f' : 'png'))
    const actual = await this.vendor.frameRecord(path)
    if (actual.sha256 !== record.sha256 || actual.byteLength !== record.byteLength) throw new Error('The rendered frame changed on disk.')
    return path
  }

  stop() {
    for (const job of this.#active.values()) job.controller.abort(new Error('The application is closing.'))
  }

  #source(job, index) { return join(job.directory, this.vendor.frameName(index, 'glb')) }
  #save(job) { return writeAtomic(join(job.directory, manifest), JSON.stringify(job.state)) }

  #owned(root, id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid render job ID.')
    const job = this.#active.get(id)
    if (!job || job.directory !== join(root, id)) throw new Error('This render job is unavailable.')
    return job
  }

  async #read(root, id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid render job ID.')
    const directory = projectPath(root, id)
    const active = this.#active.get(id)
    if (active?.directory === directory) return active
    const state = JSON.parse(await readBounded(projectPath(directory, manifest), 2 * 1024 ** 2))
    if (state.version !== 1 || state.id !== id || !Array.isArray(state.frames) || !Array.isArray(state.sourceHashes)) throw new Error('Invalid render manifest.')
    const { renderer, ...settings } = state.settings
    this.vendor.assertModelRenderSettings(settings)
    this.vendor.validateRenderer({ renderer, device: settings.device, style: settings.shader === 'pbr' ? 'standard' : 'toon', antiAliasing: settings.antiAliasing })
    if (['queued', 'rendering', 'preparing'].includes(state.state)) state.state = 'interrupted'
    return { directory, state }
  }

  async #enqueue(job) {
    job.state.state = 'queued'
    delete job.state.error
    try { await this.#save(job) }
    catch (error) { this.#active.delete(job.state.id); throw error }
    this.#queue = this.#queue.then(() => this.#render(job), () => this.#render(job))
    void this.#queue.catch(console.error)
  }

  async #render(job) {
    const { state, directory, controller: { signal } } = job
    try {
      signal.throwIfAborted()
      state.state = 'rendering'
      await this.#save(job)
      const hdr = state.environment?.hdrHash ? await readBounded(projectPath(directory, 'environment.hdr'), 64 * 1024 ** 2) : null
      for (let index = 0; index < state.frameCount; index++) {
        signal.throwIfAborted()
        // A resume retains only the contiguous, hash-verified prefix.
        if (index < state.frames.length) {
          try {
            await this.artifact(job, index)
            if (state.settings.device === 'cpu') await this.artifact(job, index, true)
            continue
          } catch { state.frames.length = index }
        }
        const temporary = await mkdtemp(join(directory, '.frame-'))
        try {
          const source = projectPath(directory, this.vendor.frameName(index, 'glb'))
          const captured = await this.vendor.frameRecord(source)
          if (captured.sha256 !== state.sourceHashes[index]) throw new Error('A captured scene frame changed on disk.')
          const { warnings, ...files } = await renderFrame({ vendor: this.vendor, runtime: this.runtime, source,
            temporary, output: directory, index, settings: state.settings, fps: state.fps, hdr, environment: state.environment, signal })
          state.frames.push(files)
          state.warnings = [...new Set([...state.warnings, ...warnings])].slice(0, 32)
          await this.#save(job)
        } finally { await rm(temporary, { recursive: true, force: true }) }
      }
      state.state = 'completed'
    } catch (error) {
      state.state = signal.aborted ? 'cancelled' : 'failed'
      state.error = String(error.message).slice(0, 3000)
    } finally {
      try { await this.#save(job) }
      finally { this.#active.delete(state.id) }
    }
  }
}

module.exports = { RenderJobs }
