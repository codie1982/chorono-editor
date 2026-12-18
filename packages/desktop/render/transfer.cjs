const { mkdir, copyFile, link, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { createReadStream, createWriteStream } = require('node:fs')
const { pipeline } = require('node:stream/promises')
const {encodeVideo}=require('./videoEncoder.cjs')
const {stageFrames}=require('./frameStage.cjs')
const {videoProfile}=require('./videoProfiles.cjs')
const { basename, dirname, extname, join } = require('node:path')
const { tmpdir } = require('node:os')
const { dialog, nativeImage } = require('electron')
const { readBounded, safeName } = require('../project/files.cjs')
const { captureFrame } = require('./capture.cjs')
const { nativeTool } = require('./toolPaths.cjs')


const MAX_GLB = 16 * 1024 ** 2

/** Use Chorono Render's source converters at the application's file boundary.
 * The editor receives the admitted GLB and warnings, never a filesystem path. */
class SceneTransfer {
  constructor(window, vendor, runtime) {
    this.window = window
    this.vendor = vendor
    this.binary = nativeTool(runtime, 'chorono-render')
  }

  async formats() { return this.vendor.exportFormats() }

  async open() {
    const extensions = ['blend', 'zip', ...await this.vendor.importFormats()]
    const selected = await dialog.showOpenDialog(this.window, {
      title: 'Import 3D model or scene', properties: ['openFile'], filters: [{ name: '3D models and scenes', extensions }],
    })
    if (selected.canceled || !selected.filePaths.length) return null
    const filename = selected.filePaths[0]
    const extension = extname(filename).toLowerCase()
    if (extension === '.glb') return { name: basename(filename), bytes: await readBounded(filename, MAX_GLB), warnings: [] }
    const temporary = await mkdtemp(join(tmpdir(), 'chorono-import-3d-'))
    try {
      const workspace = new this.vendor.DesktopWorkspace(join(temporary, 'sources'), this.binary)
      let options = {}, source
      try { source = await workspace.open(filename) }
      catch (error) {
        if (!(error instanceof this.vendor.ArchiveEntryRequired) || error.entries.length > 30) throw error
        const entry = await this.#choose('Choose a scene inside the archive', error.entries)
        if (!entry) return null
        options = { entry }
        source = await workspace.open(filename, undefined, undefined, undefined, options)
      }
      if (source.blend?.scenes.length > 1 || source.blend?.actions.length > 1) {
        const scene = source.blend.scenes.length > 1 ? await this.#choose('Choose a Blender scene', source.blend.scenes.slice(0, 30), source.blend.scene) : source.blend.scene
        if (!scene) return null
        const choices = ['Saved scene pose', ...source.blend.actions.slice(0, 29)]
        const action = source.blend.actions.length ? await this.#choose('Choose a Blender Action', choices, source.blend.action) : choices[0]
        if (!action) return null
        source = await workspace.open(filename, undefined, undefined, action === choices[0] ? undefined : action, { ...options, blendScene: scene })
      }
      const target = join(temporary, 'model.glb')
      const report = await workspace.exportScene(source.id, target, { target: 'glb' })
      return { name: basename(filename, extension) + '.glb', bytes: await readBounded(target, MAX_GLB),
        warnings: (report.warnings ?? source.warnings).map(issue => issue.message) }
    } finally { await rm(temporary, { recursive: true, force: true }) }
  }

  async save(bytes, format, name) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 20 || bytes.length > MAX_GLB || !((await this.formats()).includes(format)))
      throw new Error('Choose a supported 3D export format and scene.')
    const extension = this.vendor.sceneSuffix(format)
    const filename = await saveTarget(this.window, 'Export 3D scene', name, extension)
    if (!filename) return null
    const temporary = await mkdtemp(join(tmpdir(), 'chorono-export-3d-'))
    try {
      const workspace = new this.vendor.DesktopWorkspace(join(temporary, 'sources'), this.binary)
      const input = join(temporary, 'editor.glb')
      await writeFile(input, bytes)
      const source = await workspace.open(input)
      const report = await workspace.exportScene(source.id, filename, { target: format, time: 0 })
      return { name: basename(filename), warnings: report.warnings?.map(issue => issue.message) ?? [] }
    } finally { await rm(temporary, { recursive: true, force: true }) }
  }

  async #choose(message, values, defaultValue) {
    const response = await dialog.showMessageBox(this.window, { type: 'question', message, buttons: ['Cancel', ...values],
      defaultId: Math.max(0, values.indexOf(defaultValue) + 1), cancelId: 0, noLink: true })
    return values[response.response - 1]
  }
}

const { rangeOf,writeSequenceFolder }=require('./sequenceDelivery.cjs')

/** Select a parent only. The leaf comes from a sanitized project label. */
async function folderTarget(window,name) {
  const leaf=safeName(name||'Render','Render')
  const result=await dialog.showOpenDialog(window,{title:'Choose a parent folder for '+leaf,properties:['openDirectory','createDirectory']})
  return result.canceled?null:join(result.filePaths[0],leaf)
}

const formats = { mov:'mov', folder:'folder', png: 'png', jpeg: 'jpg', webp: 'webp', raw: 'rgba32f', sequence: 'zip', mp4: 'mp4', webm: 'webm' }

/** Stream the stored PNG ZIP into an owned staging path, with bounded memory,
 * cancellation and a size limit below the ZIP32 maximum. */
async function archiveFrames(vendor, source, target, signal) {
  async function* chunks() {
    let output = []
    let bytes = 0
    const zip = new vendor.Zip((error, data) => {
      if (error) throw error
      bytes += data.byteLength
      if (bytes > 0xffffffff) throw new Error('The PNG sequence exceeds the ZIP size limit.')
      output.push(data)
    })
    try {
      for (let index = 0; index < source.frameCount; index++) {
        signal.throwIfAborted()
        const file = await source.frame(index)
        const entry = new vendor.ZipPassThrough(vendor.frameName(index))
        zip.add(entry)
        for await (const data of createReadStream(file, { signal })) {
          entry.push(data)
          yield* output
          output = []
        }
        entry.push(new Uint8Array(), true)
        yield* output
        output = []
      }
      zip.end()
      yield* output
    } finally { zip.terminate() }
  }
  await pipeline(chunks(), createWriteStream(target, { flags: 'wx' }), { signal })
}

/** Encode a numbered, consecutive PNG sequence through the installed media tools. */
async function encodeDelivery(vendor, runtime, source, target, format, signal, options) {
  if(format==='sequence') return archiveFrames(vendor,source,target,signal)
  const rate=vendor.frameRate(source.fps)
  for(let i=0;i<source.frameCount;i++) {
    signal.throwIfAborted()
    await source.frame(i)
  }
  return encodeVideo(runtime,{...source,rate:rate.numerator+'/'+rate.denominator},target,format,options,signal)
}

/** Reject incompatible profile fields before opening a save dialog. */
function validateProfile(format,width,height,options) {
  if(['mp4','mov','webm'].includes(format)) {
    videoProfile(format,options)
    if(width%2||height%2)throw new Error('Video requires even pixel dimensions.')
  }else if(options?.codec!==undefined||options?.quality!==undefined||options?.bitrateKbps!==undefined) {
    throw new Error('Video settings require video output.')
  }
}

/** Read only the alpha byte from native decoded GPU PNGs. */
async function gpuAlpha(path,width,height) {
  const bitmap=nativeImage.createFromBuffer(await readFile(path)).toBitmap()
  if(bitmap.length!==width*height*4)throw Error('Invalid GPU frame.')
  const alpha=Buffer.alloc(width*height)
  for(let i=0;i<alpha.length;i++)alpha[i]=bitmap[i*4+3]
  return alpha
}

/** Export a finished job's retained artifacts. Encoding never submits a render. */
async function exportOutput(window, vendor, runtime, jobs, job, format, frame, signal, options) {
  if (format === 'layers') {
    const target = await folderTarget(window, options?.name || 'Render layers')
    if (!target) return null
    await require('./sequenceDelivery.cjs').publishFolder(target, signal, async root => {
      for await (const {path,data} of require('./channelDelivery.cjs').channelFiles(jobs,job,options,signal,gpuAlpha)) {
        const file = join(root,path)
        await mkdir(dirname(file),{recursive:true})
        await writeFile(file,data,{flag:'wx',signal})
      }
    })
    return {name:basename(target)}
  }
  if (!Object.hasOwn(formats, format)) throw new Error('Choose a valid output format.')
  const { state } = job
  const extent = formats[format]
  const sequence = format === 'folder' || format === 'sequence' || ['mp4','mov','webm'].includes(format)
  const file = sequence ? null : await jobs.artifact(job, frame, format === 'raw')
  validateProfile(format,state.settings.width,state.settings.height,options)
  const {from,count}=rangeOf(state.frameCount,options)
  const name=options?.name||`Render-${state.id.slice(0,8)}`
  const source={directory:job.directory,width:state.settings.width,height:state.settings.height,
    fps:state.fps,from,frameCount:count,frame:index=>jobs.artifact(job,from+index)}
  if(format==='folder') {
    const target=await folderTarget(window,name)
    if(!target)return null
    await writeSequenceFolder(target,source,vendor.frameName,signal)
    return {name:basename(target)}
  }
  const filename = await saveTarget(window, 'Export rendered output', name, extent)
  if (!filename) return null
  const stage = await mkdtemp(join(dirname(filename), '.chorono-delivery-'))
  const temporary = join(stage, `output.${extent}`)
  try {
    if (sequence) await encodeDelivery(vendor,runtime,source,temporary,format,signal,options)
    else if (format === 'jpeg') {
      const image = nativeImage.createFromBuffer(await readFile(file))
      if (image.isEmpty()) throw new Error('Unable to decode rendered PNG.')
      await writeFile(temporary, image.toJPEG(95))
    } else if (format === 'webp') {
      const { png: webp } = await captureFrame(runtime, { png: new Uint8Array(await readFile(file)) }, AbortSignal.any([signal, AbortSignal.timeout(30_000)]))
      if (webp.length < 12 || webp.toString('ascii', 8, 12) !== 'WEBP') throw new Error('WebP encoding failed.')
      await writeFile(temporary, webp)
    }
    else await copyFile(file, temporary)
    signal.throwIfAborted()
    await link(temporary, filename)
    return { name: basename(filename) }
  } finally { await rm(stage, { recursive: true, force: true }) }
}

/** Stage composite frames on the destination volume. The destination only
 * appears after the whole sequence or video succeeds. Main owns all paths. */
async function beginCompositeDelivery(window, vendor, runtime, request, signal) {
  const { width, height, fps, frameCount, format, name } = request ?? {}
  if (![width, height].every(value => Number.isInteger(value) && value >= 32 && value <= 2048) ||
    !Number.isInteger(frameCount) || frameCount < 1 || frameCount > 1800 || !Number.isInteger(fps) || fps < 1 || fps > 120 ||
    width * height * frameCount * 4 > 4 * 1024 ** 3 || !['png', 'sequence', 'folder', 'mp4', 'mov', 'webm'].includes(format) ||
    format === 'png' && frameCount !== 1 || typeof name !== 'string' || name.length > 160)
    throw new Error('Choose valid output settings within the composition size and duration limits.')
  validateProfile(format,width,height,request)
  const filename = format==='folder'?await folderTarget(window,name):await saveTarget(window, 'Export composition', name || 'Render composition', formats[format])
  signal.throwIfAborted()
  if (!filename) return null
  return stageFrames(dirname(filename),vendor,request,signal,async ({directory,frame})=>{
      if(format==='folder') {
        await writeSequenceFolder(filename,{frameCount,frame},vendor.frameName,signal)
        return {name:basename(filename)}
      }
      const target = format === 'png' ? frame(0) : join(directory, `output.${formats[format]}`)
      if (format !== 'png') await encodeDelivery(vendor, runtime, { width, height, fps, frameCount, frame, directory }, target, format, signal, request)
      signal.throwIfAborted()
      await link(target, filename)
      return { name: basename(filename) }
  })
}

async function saveTarget(window, title, name, extension) {
  const selected = await dialog.showSaveDialog(window, { title, defaultPath: `${safeName(String(name).slice(0, 160))}.${extension}`,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }] })
  return selected.canceled ? null : selected.filePath
}

module.exports = { gpuAlpha, SceneTransfer, exportOutput, beginCompositeDelivery }
