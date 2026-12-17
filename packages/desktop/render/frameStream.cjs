const {stat, readFile, writeFile} = require('node:fs/promises')
const {join} = require('node:path')
const {tmpdir} = require('node:os')
const {mixBytes, validateMix} = require('./audioPayload.cjs')
const {videoProfile} = require('./videoProfiles.cjs')
const {encodeVideo} = require('./videoEncoder.cjs')
const {stageFrames} = require('./frameStage.cjs')
const {MAX_OUTPUT_BYTES} = require('./passes.cjs')

/** Bound the bytes arriving through the isolated desktop bridge. Requests
 * contain no paths. Profile and payload checks happen before any file IO. */
function validateStream(request) {
  const {version,width,height,frameCount,fps,format,sampleRate,durationMs,audio,maxBytes} = request ?? {}
  if (version !== 1 || ![width,height].every(n=>Number.isInteger(n)&&n>=32&&n<=4096&&n%2===0) ||
      !Number.isFinite(fps) || fps<1 || fps>120 || !Number.isInteger(frameCount) || frameCount<1 || frameCount>1800 ||
      width*height*frameCount*4 > MAX_OUTPUT_BYTES || !Number.isSafeInteger(maxBytes) ||
      maxBytes<32 || maxBytes>128*1024**2)
    throw new Error('Invalid or oversized video stream.')
  const profile=videoProfile(format,request)
  const length=mixBytes(durationMs,sampleRate,format)
  if (frameCount!==Math.max(1,Math.ceil(durationMs/1000*fps-1e-9)))
    throw new Error('Video and selected duration differ.')
  if (length ? !(audio instanceof Uint8Array) || audio.byteLength!==length : audio!==undefined)
    throw new Error('Audio payload does not match the selected range.')
  if (length) validateMix(audio,sampleRate)
  return profile
}

/** Render one desktop movie from consecutive full-resolution PNGs and an
 * optional stereo mix. Only the verified, size-limited movie goes back to the
 * renderer. Files live in the same cancellable stage as 3D composition export. */
async function beginFrameStream(vendor, runtime, request, signal) {
  const profile=validateStream(request)
  const {width,height,frameCount,fps,format,sampleRate,audio,maxBytes}=request
  return stageFrames(tmpdir(),vendor,request,signal,async ({directory})=>{
    const wav=audio ? join(directory,'mix.wav') : undefined
    if (wav) await writeFile(wav,audio,{signal,flag:'wx',mode:0o600})
    const target=join(directory,'movie.'+profile.format)
    await encodeVideo(runtime,{directory,width,height,frameCount,rate:String(fps),wav},target,format,profile,signal)
    const {size}=await stat(target)
    if (size<32 || size>maxBytes) throw new Error('Encoded movie exceeds the delivery limit.')
    const bytes=await readFile(target,{signal})
    signal.throwIfAborted()
    if(bytes.byteLength!==size)throw new Error('Incomplete movie delivery.')
    return {bytes,codec:profile.codec,format,frameCount,sampleRate}
  })
}
module.exports={beginFrameStream,validateStream}
