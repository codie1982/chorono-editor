const { app, ipcMain, dialog, nativeImage, shell } = require('electron')
const { existsSync } = require('node:fs')
const { mkdir, realpath } = require('node:fs/promises')
const { createHash, randomUUID } = require('node:crypto')
const { basename, join } = require('node:path')
const { ensureProjectDirectory, projectPath, readBounded, writeAtomic } = require('../project/files.cjs')
const { isDataPass, deliveredPasses } = require('./passes.cjs')
const { RenderJobs } = require('./jobs.cjs')
const { blenderTool, nativeTool } = require('./toolPaths.cjs')
const { SceneTransfer, exportOutput, beginCompositeDelivery } = require('./transfer.cjs')
const { beginMovieFile } = require('./movieFile.cjs')
const { recoveryInfo, recoveryRoot } = require('./movieRecovery.cjs')
const { beginFrameStream } = require('./frameStream.cjs')

const COMPOSITION_LIMIT = 256 * 1024

/** A composition references local job IDs and frame indices only. Validate the
 * stored data before it reaches a timeline or crosses the project boundary. */
function validateComposition(value) {
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
  const text = (s, limit) => typeof s === 'string' && s.length > 0 && s.length <= limit
  if (!value || value.version !== 1 || !integer(value.fps, 1, 120) || !Array.isArray(value.layers) || value.layers.length > 16)
    throw new Error('Invalid render composition.')
  const ids = new Set()
  for (const layer of value.layers) {
    if (!layer || !text(layer.id, 100) || ids.has(layer.id) || !text(layer.name, 100) ||
      typeof layer.visible !== 'boolean' || !Array.isArray(layer.clips) || layer.clips.length > 128) throw new Error('Invalid composition layer.')
    ids.add(layer.id)
    for (const clip of layer.clips) {
      if (!clip || !text(clip.id, 100) || ids.has(clip.id) ||
        typeof clip.jobId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(clip.jobId) ||
        !integer(clip.start, 0, 1799) || !integer(clip.inFrame, 0, 1799) || !integer(clip.outFrame, clip.inFrame + 1, 1800) ||
        (clip.pass !== undefined && !['beauty', 'alpha', 'mask', 'visibleMask','dof'].includes(clip.pass)) ||
        (clip.opacity !== undefined && (!Number.isFinite(clip.opacity) || clip.opacity < 0 || clip.opacity > 1)) ||
        (clip.blend !== undefined && !['source-over', 'screen', 'multiply'].includes(clip.blend)) ||
        (clip.maskClipId !== undefined && !text(clip.maskClipId, 100)) ||
        (clip.invertMask !== undefined && typeof clip.invertMask !== 'boolean') ||
        !integer(clip.hold, 1, 1800)) throw new Error('Invalid composition clip.')
      if (clip.focus !== undefined) {
        if (clip.pass && clip.pass !== 'beauty') throw Error('Focus requires Beauty and Depth.')
        require('./passes.cjs').focusSettings(clip.focus)
      }
      ids.add(clip.id)
    }
  }
  const clips = new Map(value.layers.flatMap(layer => layer.clips.map(clip => [clip.id, clip])))
  for (const clip of clips.values()) {
    if (!clip.maskClipId) continue
    const mask = clips.get(clip.maskClipId)
    if (!mask || !['alpha', 'mask', 'visibleMask'].includes(mask.pass) || (mask.jobId === clip.jobId && mask.pass !== 'visibleMask') || clip.pass && !['beauty','dof'].includes(clip.pass))
      throw new Error('Invalid render mask.')
  }
  return { version: 1, fps: value.fps, layers: value.layers.map(({ id, name, visible, clips }) =>
    ({ id, name, visible, clips: clips.map(({ id, jobId, start, inFrame, outFrame, hold, pass, opacity, blend, maskClipId, invertMask }) =>
      ({ id, jobId, start, inFrame, outFrame, hold, pass, opacity, blend, maskClipId, invertMask })) })) }
}

/** Bridge the editor sandbox to the bundled renderer. Project roots, HDR
 * assets, converter paths and delivery destinations are owned by main. */
function registerRender({ window, origin, runtime, profile, projects }) {
  const blender = blenderTool(runtime)
  if (existsSync(blender)) process.env.CHORONO_BLENDER = blender
  const assimp = nativeTool(runtime, 'assimp')
  if (existsSync(assimp)) process.env.CHORONO_ASSIMP = assimp
  const ffmpeg = nativeTool(runtime, 'ffmpeg')
  if (existsSync(ffmpeg)) process.env.CHORONO_FFMPEG_PATH = ffmpeg
  const vendor = require(join(runtime, 'renderVendor.cjs'))
  const transfer = new SceneTransfer(window, vendor, runtime)
  const contents = window.webContents
  const notifyProjectTree = () => { if (!contents.isDestroyed()) contents.send('chorono:project-files-changed') }
  const jobs = new RenderJobs(vendor, runtime, notifyProjectTree)
  let delivery
  let operations = 0

  async function scope(projectKey, sceneId) {
    if (typeof sceneId !== 'string' || !sceneId.length || sceneId.length > 512) throw new Error('Choose an active 3D scene.')
    const local = join(profile, '3d-outputs')
    if (!projectKey) await mkdir(local, { recursive: true, mode: 0o700 })
    const root = projectKey ? projects.renderRoot(projectKey) : await realpath(local)
    const key = createHash('sha256').update(sceneId).digest('hex').slice(0, 24)
    await ensureProjectDirectory(root, key)
    return projectPath(root, key)
  }

  /** Share one cancellable delivery across 2D movies and 3D compositions.
   * The chosen IPC command determines whether the session can open a file picker. */
  async function beginDelivery(request, stream) {
    if (delivery) throw new Error('A delivery is already in progress.')
    const current = { controller: new AbortController(), token: randomUUID(), stream }
    delivery = current
    try {
      current.session = stream === 'file'
      ? await beginMovieFile({ vendor, runtime, profile, memory: () => app.getAppMetrics().reduce((sum,p)=>sum+p.memory.workingSetSize*1024,0), pick: async (defaultPath, format) => {
        const result = await dialog.showSaveDialog(window, { defaultPath, filters: [{ name: format.toUpperCase(), extensions: [format] }] })
        return result.canceled ? null : result.filePath
      } }, request, current.controller.signal)
      : stream
      ? await beginFrameStream(vendor, runtime, request, current.controller.signal)
      : await beginCompositeDelivery(window, vendor, runtime, request, current.controller.signal)
      current.controller.signal.throwIfAborted()
      if (current.session) return stream === 'file' ? {token:current.token,...current.session.info} : current.token
      delivery = undefined
      return null
    } catch (error) {
      try { await current.session?.dispose() }
      finally { delivery = undefined }
      throw error
    }
  }

  /** Serialize uploads and discard stale tokens from cancelled deliveries. */
  async function compositeOperation(token, callback, finish = false, stream = false) {
    const current = delivery
    if (!current?.session || current.token !== token || current.pending || (finish && current.stream !== stream)) throw new Error('This composition export is unavailable.')
    current.pending = callback(current.session)
    try { return await current.pending }
    finally {
      current.pending = undefined
      if (finish) {
        try { await current.session.dispose() }
        finally { if (delivery === current) delivery = undefined }
      }
    }
  }

  /** Abort encoding or upload before disposing the staged frames. */
  async function cancelDelivery(token) {
    const current = delivery
    if (!current || token !== undefined && token !== current.token) return
    current.controller.abort()
    if (current.session) {
      try { await current.pending?.catch(() => undefined); await current.session.dispose() }
      finally { if (delivery === current) delivery = undefined }
    }
  }

  let compositionOperation = Promise.resolve()
  /** Interlock deletion with timeline persistence so neither operation can
   * invalidate references validated by the other. */
  function updateComposition(callback) {
    const result = compositionOperation.then(callback)
    compositionOperation = result.catch(() => undefined)
    return result
  }

  /** Read the scene's authored composition, if it has been saved. */
  async function readComposition(root) {
    try { return validateComposition(JSON.parse(await readBounded(projectPath(root, 'composition.json', true), COMPOSITION_LIMIT))) }
    catch (error) { if (error.code === 'ENOENT') return null; throw error }
  }

  /** Report the same saved timeline references in the queue and at deletion. */
  function removalReason(composition, id) {
    const layers = composition?.layers.filter(layer => layer.clips.some(clip => clip.jobId === id))
    return layers?.length ? `Remove the clips using this output first. Timeline layers: ${layers.map(layer => layer.name).join(', ')}.` : undefined
  }

  /** Trash each eligible job under the composition lock. Return per-job results
   * so the renderer can keep blocked, failed or newly active jobs selected. */
  function removeOutputs(project, scene, ids) {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 300 || ids.some(id => typeof id !== 'string' || !/^[\da-f-]{36}$/.test(id)))
      throw new Error('Choose up to 300 render outputs.')
    return updateComposition(async () => {
      const root = await scope(project, scene)
      const composition = await readComposition(root)
      const removed = [], blocked = []
      for (const id of new Set(ids)) {
        try {
          const reason = removalReason(composition, id)
          if (reason) throw new Error(reason)
          await jobs.remove(root, id, path => {
            if (delivery) throw new Error('Wait for the current export to finish.')
            return shell.trashItem(path)
          })
          removed.push(id)
        } catch (error) { blocked.push({ id, reason: error.message }) }
      }
      if (project && removed.length) notifyProjectTree()
      return { removed, blocked }
    })
  }

  const handlers = {
    videoProfiles: () => require('./videoEncoder.cjs').videoCapabilities(runtime),
    formats: () => transfer.formats(),
    importScene: () => transfer.open(),
    exportScene: (_project, _scene, bytes, format, name) => transfer.save(bytes, format, name),
    pickHdr: async () => {
      const selected = await dialog.showOpenDialog(window, { title: 'Choose an HDR environment',
        properties: ['openFile'], filters: [{ name: 'Radiance HDR', extensions: ['hdr'] }] })
      if (selected.canceled || !selected.filePaths.length) return null
      const filename = selected.filePaths[0]
      const bytes = await readBounded(filename, 64 * 1024 ** 2)
      vendor.parseHdr(bytes)
      const hash = vendor.environmentHash(bytes)
      await projects.renderEnvironments.add(bytes, hash)
      return { hash, name: basename(filename).slice(0, 200) }
    },
    begin: async (project, scene, request) => {
      const root = await scope(project, scene)
      const hash = request?.environment?.hdrHash
      let environment = hash ? await projects.renderEnvironment(hash, project) : undefined
      if (hash && !environment && request?.restoreJobId) {
        const bytes = await jobs.savedEnvironment(root, request.restoreJobId, hash)
        if (bytes) {
          await projects.renderEnvironments.add(bytes, hash)
          environment = await projects.renderEnvironment(hash, project)
        }
      }
      return jobs.begin(root, request, environment, project ? { sceneId: scene, autoSave: request.autoSave === true } : undefined)
    },
    put: async (project, scene, id, index, bytes) => jobs.put(await scope(project, scene), id, index, bytes),
    submit: async (project, scene, id) => jobs.submit(await scope(project, scene), id),
    list: async (project, scene) => {
      const root = await scope(project, scene)
      const [outputs, composition] = await Promise.all([jobs.list(root), readComposition(root).catch(() => null)])
      return outputs.map(job => ({ ...job, removalBlocked: removalReason(composition, job.id) }))
    },
    temporarySize: async (project, scene) => jobs.temporarySize(await scope(project, scene), !!project),
    cancel: async (project, scene, id) => jobs.cancel(await scope(project, scene), id),
    retry: async (project, scene, id) => jobs.retry(await scope(project, scene), id),
    save: (project, scene, id) => updateComposition(async () => {
      if (!project) throw new Error('Open a folder project to save this output.')
      if (delivery) throw new Error('Wait for the current export to finish.')
      await jobs.save(await scope(project, scene), id)
    }),
    removeMany: removeOutputs,
    remove: async (project, scene, id) => {
      const { blocked } = await removeOutputs(project, scene, [id])
      if (blocked.length) throw new Error(blocked[0].reason)
    },

    live: async (project, scene, id, after) => jobs.live(await scope(project, scene), id, after),
    sample: async (project, scene, id, index, pass, x, y) =>
      jobs.sample(await scope(project, scene), id, index, pass, x, y),
    frame: async (project, scene, id, index, variant) => {
      const thumb = variant?.thumbnail
      let image
      if (variant?.focus || isDataPass(variant) || variant === 'maskCoverage' || isDataPass(thumb)) {
        const coverage = variant === 'maskCoverage'
        const { bitmap, width, height } = await jobs.planeBitmap(await scope(project, scene), id, index,
          coverage ? 'visibleMask' : thumb ?? variant, coverage)
        image = nativeImage.createFromBitmap(bitmap, { width, height })
        if (!thumb) return new Uint8Array(image.toPNG())
      } else {
        if (variant !== undefined && variant !== 'thumbnail') throw new Error('Choose a valid preview size.')
        const bytes = await readBounded(await jobs.preview(await scope(project, scene), id, index), 32 * 1024 ** 2)
        if (!variant) return new Uint8Array(bytes)
        image = nativeImage.createFromBuffer(bytes)
      }
      if (image.isEmpty()) throw new Error('The rendered preview could not be decoded.')
      const { width, height } = image.getSize()
      const scale = Math.min(1, 112 / width, 64 / height)
      return new Uint8Array(image.resize({
        width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)),
      }).toPNG())
    },
    exportOutput: async (project, scene, id, format, index, options) => {
      if (delivery) throw new Error('A delivery is already in progress.')
      const controller = new AbortController()
      delivery = { controller }
      try {
        const job = await jobs.completed(await scope(project, scene), id)
        return await exportOutput(window, vendor, runtime, jobs, job, format, index, controller.signal, options)
      } finally { delivery = undefined }
    },
    beginComposite: request => beginDelivery(request, false),
    beginMovieFile: request => beginDelivery(request, 'file'),
    movieRecovery: async (key, action, index) => {
      if (action === 'clear' && delivery) throw Error('Wait for delivery before clearing frames.')
      if (action === 'preview') {
        if (!Number.isSafeInteger(index) || index < 0 || index >= 72000) throw Error('Invalid frame number.')
        const bytes = await readBounded(join(await recoveryRoot(profile,key),vendor.frameName(index)),72*1024**2)
        const image = nativeImage.createFromBuffer(bytes)
        if (image.isEmpty()) throw Error('Unreadable frame.')
        return image.resize({width:240}).toDataURL()
      }
      return recoveryInfo(profile,key,action === 'clear')
    },
    putMovieAudio: (token, offset, bytes) => compositeOperation(token, session => session.audio(offset, bytes)),
    finishMovieFile: token => compositeOperation(token, session => session.finish(), true, 'file'),
    beginFrameStream: request => beginDelivery(request, true),
    putComposite: (token, index, bytes, timeMs) => compositeOperation(token, session => session.put(index, bytes, timeMs)),
    finishComposite: token => compositeOperation(token, session => session.finish(), true),
    finishFrameStream: token => compositeOperation(token, session => session.finish(), true, true),
    getComposition: async (project, scene) => readComposition(await scope(project, scene)),
    setComposition: (project, scene, value, expected) => updateComposition(async () => {
      const next = validateComposition(value)
      const json = JSON.stringify(next)
      if (Buffer.byteLength(json) > COMPOSITION_LIMIT) throw new Error('The composition is too large to save.')
      const root = await scope(project, scene)
      const previous = await readComposition(root)
      if (expected !== undefined && JSON.stringify(previous) !== JSON.stringify(expected === null ? null : validateComposition(expected)))
        throw new Error('The Export composition changed. Reopen it before editing.')
      const key = clip => clip.jobId + '/' + (clip.pass ?? 'beauty')
      const existing = new Set(previous?.layers.flatMap(layer => layer.clips.map(key)))
      const verified = new Map()
      for (const layer of next.layers) for (const clip of layer.clips) {
        if (existing.has(key(clip))) continue
        if (!verified.has(clip.jobId)) verified.set(clip.jobId, deliveredPasses((await jobs.completed(root, clip.jobId)).state))
        if (!verified.get(clip.jobId).includes(clip.pass ?? 'beauty')) throw new Error('This channel was not rendered.')
      }
      await writeAtomic(projectPath(root, 'composition.json', true), json)
    }),
    cancelExport: cancelDelivery,
  }
  ipcMain.handle('chorono:render', async (event, command, ...args) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin || !Object.hasOwn(handlers, command)) throw new Error('Unknown render command.')
    operations++
    try { return await handlers[command](...args) }
    finally { operations-- }
  })
  window.once('closed', () => {
    ipcMain.removeHandler('chorono:render')
    void cancelDelivery().catch(console.error)
    jobs.stop()
  })
  return () => operations > 0 || jobs.busy || Boolean(delivery)
}

module.exports = { registerRender }
