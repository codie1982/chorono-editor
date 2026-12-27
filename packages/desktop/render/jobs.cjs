const { createHash, randomUUID } = require('node:crypto')
const { mkdir, mkdtemp, readdir, rm, copyFile, rename, lstat, realpath } = require('node:fs/promises')
const { existsSync } = require('node:fs')
const { join } = require('node:path')
const { readBounded, writeAtomic, projectPath, ensureProjectDirectory } = require('../project/files.cjs')
const { shotHistory, resumeFrame, gpuSequence } = require('./shotHistory.cjs')
const { renderFrame } = require('./frameRenderer.cjs')

const { readPlane, samplePlane, previewPlane, identityPass } = require('./dataPlanes.cjs')
const { refocus, focusBitmap } = require('./focus.cjs')
const { retainRawBeauty, bakeSettings, aoSettings, isDataPass, supportsTransparentToon, renderPasses, deliveredPasses, estimatedFrameBytes, MAX_OUTPUT_BYTES } = require('./passes.cjs')
const manifest = 'render.json'
const { PoseStorage, poseFile, materializePose } = require('./poseStorage.cjs')
const { RenderAdmission } = require('./admission.cjs')
const { requireSpace } = require('../project/capacity.cjs')
const { waitForMemory } = require('../project/pressure.cjs')

/** Conservative uncompressed frame estimate including requested channels. */
function outputBytes({settings, frameCount, passes}, count = frameCount) {
  return estimatedFrameBytes(settings.width * settings.height, count, settings.device === 'cpu', passes, settings.toonFinish?.compactBeauty)
}
const MAX_ACTIVE_JOBS = 8
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** Owns staged sources and an application-wide serial CPU/GPU queue. Each job
 * persists its captured settings and verified frame list in the owning scope. */
class RenderJobs {
  #active = new Map()

  /** Whether a native render is still receiving, processing, or delivering frames. */
  get busy() { return this.#active.size > 0 }
  #queue = Promise.resolve()
  #removing = new Set()
  #admission = new RenderAdmission()

  constructor(vendor, runtime, onSaved = () => {}) {
    this.vendor = vendor
    this.runtime = runtime
    this.onSaved = onSaved
  }

  /** Compute remaining work and keep the volume identifier inside main. */
  #budget(root, folder) {
    return this.#admission.capacity(root, folder, this.#active,
      state => outputBytes(state, state.frameCount - state.frames.length))
  }

  /** Only publish the user-facing ceilings. */
  async capacity(root, folder) {
    const { device, ...limits } = await this.#budget(root, folder)
    this.#transport ??= require('./transport.cjs').transportCapabilities(this.runtime)
    return { ...limits, transport: await this.#transport }
  }

  #transport

  /** The active job becomes visible before the next budget calculation. */
  begin(root, request, environmentFile, project) {
    return this.#admission.run(() => this.#begin(root, request, environmentFile, project))
  }

  /** Validate and persist one job while holding the admission queue. */
  async #begin(root, request, environmentFile, project) {
    if (this.#active.size >= MAX_ACTIVE_JOBS) throw new Error('The render queue is full.')
    const { settings, renderer, frameCount, fps, startMs, revision, environment, target, cameraId, range, shots } = request ?? {}
    this.vendor.assertModelRenderSettings(settings)
    this.vendor.validateRenderer({ renderer, device: settings.device, style: settings.shader === 'pbr' ? 'standard' : 'toon', antiAliasing: settings.antiAliasing })
    if (settings.transport && (renderer !== 'cpu-embree' || environment?.visible))
      throw Error('Transport v2 needs CPU Embree and a transparent Desktop background.')
    await require('./transport.cjs').checkTransport(this.runtime, settings.transport)
    this.vendor.frameRate(fps)
    const isLabel = value => typeof value === 'string' && value.length > 0 && value.length <= 512
    if (cameraId !== undefined && !isLabel(cameraId)) throw new Error('Invalid render camera.')
    if (request.modelSourceHash !== undefined && (typeof request.modelSourceHash !== 'string' || !/^[a-f0-9]{16}$/.test(request.modelSourceHash)))
      throw new Error('Invalid 3D source fingerprint.')
    if (range !== undefined && (!['frame', 'animation', 'camera-sequence'].includes(range) || range === 'frame' && frameCount !== 1))
      throw new Error('Invalid render range.')
    const sequence = range === 'camera-sequence'
    if (sequence ? !Array.isArray(shots) || !shots.length || shots.length > 64 ||
      shots.some(shot => !shot || !isLabel(shot.cameraId) || !isLabel(shot.cameraName) ||
        !Number.isSafeInteger(shot.firstFrame) || !Number.isSafeInteger(shot.lastFrame) ||
        shot.firstFrame < 0 || shot.lastFrame < shot.firstFrame || shot.lastFrame > 1_000_000 ||
        !Number.isInteger(shot.frameCount) || shot.frameCount < 1 ||
        ![shot.lastFrame - shot.firstFrame, shot.lastFrame - shot.firstFrame + 1].includes(shot.frameCount)) ||
      shots.reduce((count, shot) => count + shot.frameCount, 0) !== frameCount : shots !== undefined) {
      throw new Error('Invalid camera sequence.')
    }

    if (target !== undefined && (!target || !['only', 'exclude', 'visible'].includes(target.mode) ||
      !isLabel(target.instanceId) || !isLabel(target.nodeId) || !isLabel(target.name))) throw new Error('Invalid render model.')
    const transparentToon = request.transparentToon === true
    if (transparentToon && (!supportsTransparentToon(settings,renderer) || environment?.visible))
      throw Error('Transparent GPU output requires WebGL2 Toon with the environment background hidden. Choose CPU · Embree.')
    if (target?.mode === 'only' && renderer !== 'cpu-embree' && !transparentToon)
      throw Error('Choose transparent GPU Toon or CPU · Embree.')
    if (!Number.isInteger(frameCount) || frameCount < 1 || frameCount > 1800 || !Number.isFinite(startMs) || startMs < 0 ||
        !Number.isSafeInteger(revision) || revision < 0) throw new Error('Invalid render range or source revision.')
    const passes = renderPasses(request.passes, renderer === 'cpu-embree', target?.mode === 'only', transparentToon, target?.mode === 'visible', settings.shader, !!settings.gi, !!settings.transport)
    if(passes.includes('indirectDiffuse')&&!settings.toonGI?.enabled)throw Error('Enable Toon GI before requesting Indirect Diffuse.')
    const focus = bakeSettings(passes, request.focus)
    const ao = aoSettings(passes, request.ao)
    const id = randomUUID()
    if (project) await ensureProjectDirectory(root, 'temporary')
    const limits = await this.#budget(root, !!project)
    if (this.#active.size >= MAX_ACTIVE_JOBS) throw Error('The render queue is full.')
    if (outputBytes({settings, frameCount, passes}) > limits.maxOutputBytes)
      throw new Error(limits.maxOutputBytes === MAX_OUTPUT_BYTES ? 'Estimated frame data exceeds 4 GiB. Reduce the range or resolution.'
        : 'Estimated frame data exceeds available storage. Free disk space or shorten the range.')
    const directory = project ? join(projectPath(root, 'temporary'), id) : join(root, id)
    const state = { version: 1, passVersion: passes.some(isDataPass) ? 2 : 1, passes, ...(ao && { ao }), ...(focus && { focus }), transparentToon, id, state: 'preparing', createdAt: new Date().toISOString(),
      rendererVersion: this.vendor.RENDERER_VERSIONS?.[renderer],
      settings: { ...settings, renderer, format: 'png' }, fps, startMs, frameCount, revision,
      environment: environment ? this.vendor.validateEnvironment(environment) : null,
      target: target ? { mode: target.mode, instanceId: target.instanceId, nodeId: target.nodeId, name: target.name } : undefined,
      cameraId, modelSourceHash: request.modelSourceHash, range, sceneId: project?.sceneId,
      projectOutput: !!project, autoSave: project?.autoSave ?? false,
      name: isLabel(request.name) ? request.name : undefined,
      cameraName: isLabel(request.cameraName) ? request.cameraName : undefined,
      shots: shots?.map(({ cameraId, cameraName, firstFrame, lastFrame, frameCount }) => ({ cameraId, cameraName, firstFrame, lastFrame, frameCount })),
      sourceHashes: [], frames: [], warnings: [] }
    const active = { root, volume: limits.device, directory, state, next: 0, poses: new PoseStorage(limits.maxSourceBytes), controller: new AbortController(), writing: false }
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
    if (job.state.state !== 'preparing' || job.writing || index !== job.next || index >= job.state.frameCount)
      throw Error('Expected the next self-contained GLB pose.')
    job.writing = true
    try {
      const dense = job.state.projectOutput && job.state.settings.renderer === 'cpu-embree'
      const hash = await this.#admission.run(async () => {
        const limits = await this.capacity(root, job.state.projectOutput)
        return job.poses.put(job.directory, this.vendor.frameName(index, 'glb'), source, dense, job.controller.signal, limits.maxSourceBytes)
      })
      job.controller.signal.throwIfAborted()
      job.state.sourceHashes.push(hash)
      job.next++
    } finally { job.writing = false }
  }

  async submit(root, id) {
    const job = this.#owned(root, id)
    if (job.state.state !== 'preparing' || job.next !== job.state.frameCount) throw new Error('The render has missing source frames.')
    await this.#enqueue(job)
  }

  async list(root) {
    const entries = await readdir(root, { withFileTypes: true })
    if (existsSync(join(root, 'temporary'))) entries.push(...await readdir(projectPath(root, 'temporary'), { withFileTypes: true }))
    const ids = new Set(entries.filter(entry => entry.isDirectory() && uuid.test(entry.name)).map(entry => entry.name))
    const records = await Promise.all([...ids].map(async id => {
      try {
        const job = await this.#read(root, id)
        return { ...job.state, savedToProject: job.directory === join(root, id) }
      } catch { return null }
    }))
    return records.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(({ sourceHashes, frames, ...job }) => ({
      ...job, completed: frames.length, raw: frames.length > 0 && frames.every(frame => frame.raw),
      imageBytes: frames.reduce((total, frame) => total + (frame.png?.byteLength || 0) + (frame.raw?.byteLength || 0) +
        Object.values(frame.planes ?? {}).reduce((size, file) => size + file.byteLength, 0), 0),
    }))
  }

  /** Sum local file lengths for temporary jobs in this scope. A render may
   * replace files during traversal. Skip those that disappear between reads. */
  async temporarySize(root, project) {
    const staging = join(root, 'temporary')
    let size = 0
    const visit = async (relative, depth) => {
      let entries
      const directory = join(root, relative)
      try {
        // Internal .frame-* directories are included. Reject linked paths,
        // including a directory replaced while frames are being written.
        if (await realpath(directory) !== directory) return
        entries = await readdir(directory, { withFileTypes: true })
      }
      catch (error) { if (error.code === 'ENOENT') return; throw error }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const child = relative ? `${relative}/${entry.name}` : entry.name
        if (entry.isDirectory() && (depth === 0 ? uuid.test(entry.name) : depth < 8)) await visit(child, depth + 1)
        else if (entry.isFile() && depth > 0) {
          const file = await lstat(join(root, child)).catch(error => { if (error.code !== 'ENOENT') throw error })
          if (file?.isFile()) size += file.size
        }
      }
    }
    if (existsSync(staging)) await visit('temporary', 0)
    if (!project) await visit('', 0)
    return size
  }

  async cancel(root, id) {
    const job = this.#owned(root, id)
    job.controller.abort(new Error('Render cancelled.'))
    if (job.state.state === 'preparing') {
      this.#active.delete(id)
      await rm(job.directory, { recursive: true, force: true })
    }
  }

  /** A retry must reacquire capacity for the outstanding frames. */
  retry(root, id) {
    return this.#admission.run(() => this.#retry(root, id))
  }

  /** Recheck persisted sources and reserve only unfinished outputs. */
  async #retry(root, id) {
    if (this.#active.size >= MAX_ACTIVE_JOBS || this.#active.has(id) || this.#removing.has(id)) throw new Error('This job is active or the queue is full.')
    const job = await this.#read(root, id)
    if (!['interrupted', 'failed', 'cancelled'].includes(job.state.state)) throw new Error('This job cannot be resumed.')
    for (let i = 0; i < job.state.frameCount; i++) poseFile(job.directory, this.vendor.frameName(i, 'glb'))
    if (this.#active.has(id) || this.#removing.has(id)) throw new Error('This render job is busy.')
    const budget = await this.#budget(root, job.state.projectOutput)
    if (outputBytes(job.state, job.state.frameCount - job.state.frames.length) > budget.maxOutputBytes)
      throw Error('Insufficient storage to resume this render.')
    job.volume = budget.device
    job.controller = new AbortController()
    this.#active.set(id, job)
    await this.#enqueue(job)
  }

  /** Release a finished job as one directory. The UI supplies the platform
   * Trash operation, preserving an OS recovery path for the captured files. */
  async remove(root, id, trash) {
    if (this.#active.has(id) || this.#removing.has(id)) throw new Error('Finish or cancel the render before removing it.')
    this.#removing.add(id)
    try {
      const job = await this.#read(root, id)
      await trash(job.directory)
    } finally { this.#removing.delete(id) }
  }

  /** Move a completed staging directory into the project's published output
   * root. Its ID and frame manifests remain valid for timeline references. */
  async save(root, id) {
    if (this.#active.has(id) || this.#removing.has(id)) throw new Error('This render job is busy.')
    this.#removing.add(id)
    try {
      const job = await this.completed(root, id)
      if (!job.state.projectOutput) throw new Error('Open a folder project to save this output.')
      await this.#publish(job)
    } finally { this.#removing.delete(id) }
  }

  /** Publish the whole job on the same volume, without copying or rewriting frames. */
  async #publish(job) {
    const destination = projectPath(job.root, job.state.id, true)
    if (job.directory === destination) return
    if (existsSync(destination)) throw new Error('A saved render already exists at this destination.')
    await rename(job.directory, destination)
    job.directory = destination
    this.onSaved()
  }

  async completed(root, id) {
    const job = await this.#read(root, id)
    if (job.state.state !== 'completed') throw new Error('Finish rendering before exporting this output.')
    return job
  }

  /** Recover only the verified HDR bytes owned by this scene's completed job. */
  async savedEnvironment(root, id, hash) {
    const job = await this.completed(root, id)
    if (job.state.environment?.hdrHash !== hash) return undefined
    const bytes = await readBounded(projectPath(job.directory, 'environment.hdr'), 64 * 1024 ** 2)
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('The saved HDRI has changed on disk.')
    return bytes
  }

  /** Read only a matched image/metadata pair for the CPU frame in flight.
   * Writers can replace either file during polling. Retry on the next poll. */
  async live(root, id, after) {
    const job = this.#active.get(id)
    const current = job?.root === root && job.live
    if (!current) return null
    const { width, height } = job.state.settings
    try {
      const meta = JSON.parse(await readBounded(projectPath(current.directory, 'live.json'), 512 * 1024))
      const { sha256, byteLength, completedTiles, totalTiles, regions } = meta
      if (meta.width !== width || meta.height !== height || !/^[\da-f]{64}$/.test(sha256)
        || !Number.isSafeInteger(totalTiles) || totalTiles < 1 || !Number.isSafeInteger(completedTiles)
        || completedTiles < 1 || completedTiles > totalTiles || !Array.isArray(regions) || regions.length > 4096) return null
      const key = `${current.index}:${completedTiles}:${sha256}`
      if (key === after) return null
      const png = await readBounded(projectPath(current.directory, 'live.png'), 32 * 1024 ** 2)
      if (png.length !== byteLength || createHash('sha256').update(png).digest('hex') !== sha256
        || job.live !== current) return null
      const boxes = regions.filter(box => box && [box.x, box.y, box.width, box.height].every(Number.isInteger)
        && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height
        && box.width > 0 && box.height > 0)
      return { key, index: current.index, width, height, completedTiles, totalTiles, regions: boxes, png: new Uint8Array(png) }
    } catch { return null }
  }

  /** Inspect only retained channels in the caller's render scope. */
  async sample(root, id, index, pass, x, y) {
    return samplePlane(await this.#read(root, id), index, pass, x, y, this.vendor)
  }

  /** Read one linear plane, returning a display-only BGRA bitmap. */
  async planeBitmap(root, id, index, pass, coverage) {
    const job = await this.#read(root, id)
    const { width, height } = job.state.settings
    const { isColorPlane, inkSettings } = require('./passes.cjs')
    if (isColorPlane(pass) || pass?.ink || pass?.focus) {
      const display = job.state.frames[index]?.display ?? { exposureEV: 0, toneMap: job.state.settings.shader === 'pbr' ? 'reinhard' : 'none' }
      const plane = name => readPlane(job,index,name,this.vendor)
      if (pass?.ink) inkSettings(pass.ink)
      let data = isColorPlane(pass) ? await plane(pass) :
        await readBounded(await this.artifact(job,index,true),width*height*16)
      if (pass?.ink) data = await require('./ink.cjs').reink(data,await plane('clean'),await plane('outline'),pass.ink)
      if (pass?.focus) data = await refocus(data,await plane('depth'),width,height,pass.focus)
      return { width, height, bitmap: focusBitmap(data, display) }
    }
    const data = await readPlane(job, index, pass, this.vendor)
    return { width, height, bitmap: previewPlane(data, pass, coverage) }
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

  #save(job) { return writeAtomic(join(job.directory, manifest), JSON.stringify(job.state)) }

  #owned(root, id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid render job ID.')
    const job = this.#active.get(id)
    if (!job || job.root !== root) throw new Error('This render job is unavailable.')
    return job
  }

  async #read(root, id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Invalid render job ID.')
    const active = this.#active.get(id)
    if (active?.root === root) return active
    const location = existsSync(join(root, id)) ? id : `temporary/${id}`
    const directory = projectPath(root, location)
    const state = JSON.parse(await readBounded(projectPath(directory, manifest), 4 * 1024 ** 2))
    if (state.version !== 1 || state.id !== id || !Array.isArray(state.frames) || !Array.isArray(state.sourceHashes)) throw new Error('Invalid render manifest.')
    aoSettings(deliveredPasses(state), state.ao)
    bakeSettings(state.passes ?? [], state.focus)
    const { renderer, ...settings } = state.settings
    this.vendor.assertModelRenderSettings(settings)
    this.vendor.validateRenderer({ renderer, device: settings.device, style: settings.shader === 'pbr' ? 'standard' : 'toon', antiAliasing: settings.antiAliasing })
    if (['queued', 'rendering', 'preparing'].includes(state.state)) state.state = 'interrupted'
    return { root, directory, state }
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
    let scratch, capture
    try {
      signal.throwIfAborted()
      state.state = 'rendering'
      await this.#save(job)
      if(state.settings.history || state.settings.transport?.temporal)scratch=await mkdtemp(join(directory,'.ink-'))
      const hdr = state.environment?.hdrHash ? await readBounded(projectPath(directory, 'environment.hdr'), 64 * 1024 ** 2) : null
      // Verify the contiguous prefix before deciding where to warm up motion.
      const planes = deliveredPasses(state).filter(isDataPass)
      let verified = 0
      for (; verified < state.frames.length; verified++) {
        signal.throwIfAborted()
        try {
          await this.artifact(job, verified)
          if (retainRawBeauty(state.settings.device === 'cpu', planes, state.settings.toonFinish?.compactBeauty))
            await this.artifact(job, verified, true)
          for (const pass of planes) await readPlane(job, verified, pass, this.vendor)
          if (planes.some(identityPass)) await readPlane(job, verified, 'identities', this.vendor)
        } catch { break }
      }
      signal.throwIfAborted()
      const start = resumeFrame(state, verified)
      state.frames.length = start
      if (gpuSequence(state)) capture = new (require('./capture.cjs').CaptureSession)()
      for (let index = start; index < state.frameCount; index++) {
        signal.throwIfAborted()
        await waitForMemory(signal)
        await requireSpace(directory, outputBytes(state, 1) * 2)
        signal.throwIfAborted()
        const temporary = await mkdtemp(join(directory, '.frame-'))
        try {
          const source = await materializePose(directory, this.vendor.frameName(index, 'glb'), temporary, signal)
          const captured = await this.vendor.frameRecord(source)
          if (captured.sha256 !== state.sourceHashes[index]) throw new Error('A captured scene frame changed on disk.')
          const { warnings, ...files } = await renderFrame({ vendor: this.vendor, runtime: this.runtime, source,
            capture, inkCut: capture && shotHistory(state,index).spec.cut,
            history: scratch && shotHistory(state,index,join(scratch,'current.ink')),
            temporary, output: directory, index, focus: state.focus, ao: state.ao, passes: state.passes, target: state.target, settings: state.settings, transparentToon: state.transparentToon, fps: state.fps, hdr, environment: state.environment, signal,
            onLiveDirectory: directory => { job.live = { directory, index } } })
          state.frames.push(files)
          state.warnings = [...new Set([...state.warnings, ...warnings])].slice(0, 32)
          await this.#save(job)
        } finally { job.live = undefined; await rm(temporary, { recursive: true, force: true }) }
      }
      state.state = 'completed'
      if (state.autoSave) {
        try {
          await this.#save(job)
          await this.#publish(job)
        } catch (error) {
          state.warnings = [...state.warnings.slice(0, 31), `Could not save to project: ${error.message}`]
        }
      }
    } catch (error) {
      state.state = signal.aborted ? 'cancelled' : 'failed'
      state.error = String(error.message).slice(0, 3000)
    } finally {
      try {
        capture?.dispose()
        if(scratch)await rm(scratch,{recursive:true,force:true})
        await this.#save(job)
      } finally { this.#active.delete(state.id) }
    }
  }
}

module.exports = { RenderJobs }
