const { createHash } = require('node:crypto')
const { readBounded } = require('../project/files.cjs')
const { readPlane, identityPass } = require('./dataPlanes.cjs')
const { deliveredPasses, planeFormats, isDataPass } = require('./passes.cjs')
const { rangeOf } = require('./sequenceDelivery.cjs')

/** Convert the ordered camera cuts back to the original source frame. */
function shotAt(state, index, vendor) {
  if (state.shots) {
    const sample = vendor.modelRenderShotSample(state.shots,index)
    if (!sample) throw Error('Invalid shot list.')
    return sample
  }
  return { cameraId: state.cameraId, sourceFrame: state.startMs * state.fps / 1000 + index }
}

/** Emit verified, unmodified planes under fixed names. Desktop consumes one at
 * a time. The broker accepts only a bounded ZIP. No source paths enter metadata. */
async function* channelFiles(jobs, job, request, signal, gpuAlpha) {
  const { state } = job
  const { settings, frames } = state
  const { width, height } = settings
  const { from, count } = rangeOf(state.frameCount, request)
  const names = request.passes
  const allowed = deliveredPasses(state)
  if (state.state !== 'completed' || !Array.isArray(names) || !names.length ||
      new Set(names).size !== names.length || names.some(p => !allowed.includes(p))) throw Error('Choose completed render layers.')
  const files = []
  const channels = names.some(identityPass) ? [...names,'identities'] : names
  for (let index = from; index < from+count; index++) {
    const frame = frames[index]
    if (!frame) throw Error('Missing rendered frame.')
    for (const pass of channels) {
      signal.throwIfAborted()
      let data, format, source
      if (isDataPass(pass) || pass === 'identities') {
        data = await readPlane(job,index,pass,jobs.vendor)
        format = pass === 'identities' ? 'json' : planeFormats[pass]
      } else if (pass === 'beauty') {
        format = 'png'
        data = await readBounded(await jobs.artifact(job,index),32*1024**2)
      } else {
        source = 'beauty.a'
        if (frame.raw) {
          const raw = await readBounded(await jobs.artifact(job,index,true),width*height*16)
          if (raw.length !== width*height*16) throw Error('Invalid color size.')
          format = 'f32'
          data = Buffer.alloc(width*height*4)
          for (let i=0;i<width*height;i++) data.writeUInt32LE(raw.readUInt32LE(16*i+12),4*i)
        } else {
          data = await gpuAlpha(await jobs.artifact(job,index),width,height)
          format = 'u8'
        }
      }
      const path = pass + '/' + jobs.vendor.frameName(index,format)
      files.push({ path, index, pass, format, source, ...shotAt(state,index,jobs.vendor),
        sourceSha256: state.sourceHashes[index], bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
      yield { path, data }
    }
  }
  const manifest = { version:1, job:state.id, revision:state.revision, renderer:settings.renderer,
    rendererVersion:state.rendererVersion, passVersion:state.passVersion, requested:state.passes, exported:names,
    width,height,fps:state.fps, origin:'top-left', endian:'little', ao:state.ao, focus:state.focus, target:state.target,
    alpha:{beauty:'straight',dof:'premultiplied',clean:'premultiplied',outline:'visible ink strength',alpha:'Beauty alpha',mask:'isolated Beauty alpha'},
    ...(settings.transport && { transport: settings.transport, environment:state.environment }),
    units:{sampleAO:'coverage-weighted accessibility',rawBeauty:'premultiplied linear RGBA before denoise',
      primary:'linear camera emission and visible sky',directD:'linear direct diffuse',directG:'linear direct glossy',
      indirectD:'linear indirect diffuse',indirectG:'linear indirect glossy',
      contactDelta:'signed linear contact correction',denoiseDelta:'signed linear filter correction',
      depth:'camera Z, scene units',normal:'world XYZ',ao:'accessibility',visibleMask:'coverage',
      faceShadow:'visibility-weighted SDF shadow before physical light',
      directBeautyLinear:'linear RGB before GI fill, premultiplied',diffuseGiRaw:'linear RGB before gain, premultiplied',
      diffuseGiApplied:'linear RGB after grading and ink, premultiplied',giEligibleCoverage:'GI coverage',giDepthMean:'mean bounces',
      indirectDiffuse:'linear RGB indirect light before gain, premultiplied',specular:'linear RGB premultiplied',reflection:'environment linear RGB premultiplied',dof:'linear RGBA premultiplied',
      clean:'linear RGBA premultiplied without ink',outline:'linear RGBA premultiplied ink',
      objectId:'uint32 identity',materialId:'uint32 identity',beauty:'sRGB PNG',mask:'coverage',alpha:'coverage'},files }
  yield {path:'layers.json', data:Buffer.from(JSON.stringify(manifest))}
}

/** A bounded, lossless archive for MCP. Never send partial results. */
async function channelArchive(jobs,job,request,signal,gpuAlpha) {
  const parts = []
  let size = 0
  const zip = new jobs.vendor.Zip((error,bytes)=>{
    if(error)throw error
    size += bytes.length
    if(size>30*1024**2)throw Error('Use a smaller range or Desktop folder export for layers over 30 MiB.')
    parts.push(bytes)
  })
  try {
    for await (const {path,data} of channelFiles(jobs,job,request,signal,gpuAlpha)) {
      const file = new jobs.vendor.ZipPassThrough(path)
      zip.add(file)
      file.push(data,true)
    }
    zip.end()
    signal.throwIfAborted()
    return new Uint8Array(Buffer.concat(parts))
  } finally { zip.terminate() }
}
module.exports={channelFiles,channelArchive}
