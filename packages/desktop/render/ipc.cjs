const { ipcMain, dialog, nativeImage } = require('electron')
const { existsSync } = require('node:fs')
const { mkdir, realpath } = require('node:fs/promises')
const { createHash } = require('node:crypto')
const { basename, join } = require('node:path')
const { ensureProjectDirectory, projectPath, readBounded } = require('../project/files.cjs')
const { RenderJobs } = require('./jobs.cjs')
const { SceneTransfer, exportOutput } = require('./transfer.cjs')

/** Bridge the editor sandbox to the bundled renderer. Project roots, HDR
 * assets, converter paths and delivery destinations are owned by main. */
function registerRender({ window, origin, runtime, profile, projects }) {
  const blender = join(runtime, 'converters/Blender.app/Contents/MacOS/Blender')
  if (existsSync(blender)) process.env.CHORONO_BLENDER = blender
  const assimp = join(runtime, 'native', 'assimp')
  if (existsSync(assimp)) process.env.CHORONO_ASSIMP = assimp
  const ffmpeg = join(runtime, 'native', 'ffmpeg')
  if (existsSync(ffmpeg)) process.env.CHORONO_FFMPEG_PATH = ffmpeg
  const vendor = require(join(runtime, 'renderVendor.cjs'))
  const jobs = new RenderJobs(vendor, runtime)
  const transfer = new SceneTransfer(window, vendor, runtime)
  const contents = window.webContents
  let delivery

  async function scope(projectKey, sceneId) {
    if (typeof sceneId !== 'string' || !sceneId.length || sceneId.length > 512) throw new Error('Choose an active 3D scene.')
    const local = join(profile, '3d-outputs')
    if (!projectKey) await mkdir(local, { recursive: true, mode: 0o700 })
    const root = projectKey ? projects.renderRoot(projectKey) : await realpath(local)
    const key = createHash('sha256').update(sceneId).digest('hex').slice(0, 24)
    await ensureProjectDirectory(root, key)
    return projectPath(root, key)
  }

  const handlers = {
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
      const hash = request?.environment?.hdrHash
      return jobs.begin(await scope(project, scene), request, hash ? await projects.renderEnvironment(hash, project) : undefined)
    },
    put: async (project, scene, id, index, bytes) => jobs.put(await scope(project, scene), id, index, bytes),
    submit: async (project, scene, id) => jobs.submit(await scope(project, scene), id),
    list: async (project, scene) => jobs.list(await scope(project, scene)),
    cancel: async (project, scene, id) => jobs.cancel(await scope(project, scene), id),
    retry: async (project, scene, id) => jobs.retry(await scope(project, scene), id),
    frame: async (project, scene, id, index, variant) => {
      if (variant !== undefined && variant !== 'thumbnail') throw new Error('Choose a valid preview size.')
      const bytes = await readBounded(await jobs.preview(await scope(project, scene), id, index), 32 * 1024 ** 2)
      if (!variant) return new Uint8Array(bytes)
      const image = nativeImage.createFromBuffer(bytes)
      if (image.isEmpty()) throw new Error('The rendered preview could not be decoded.')
      const { width, height } = image.getSize()
      const scale = Math.min(1, 112 / width, 64 / height)
      return new Uint8Array(image.resize({
        width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)),
      }).toPNG())
    },
    exportOutput: async (project, scene, id, format, index) => {
      if (delivery) throw new Error('A delivery is already in progress.')
      const controller = new AbortController()
      delivery = controller
      try {
        const job = await jobs.completed(await scope(project, scene), id)
        return await exportOutput(window, vendor, runtime, jobs, job, format, index, controller.signal)
      } finally { delivery = undefined }
    },
    cancelExport: () => delivery?.abort(),
  }
  ipcMain.handle('chorono:render', (event, command, ...args) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin || !Object.hasOwn(handlers, command)) throw new Error('Unknown render command.')
    return handlers[command](...args)
  })
  window.once('closed', () => {
    ipcMain.removeHandler('chorono:render')
    delivery?.abort()
    jobs.stop()
  })
}

module.exports = { registerRender }
