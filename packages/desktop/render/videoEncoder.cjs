const {spawn}=require('node:child_process')
const {join}=require('node:path')
const {nativeTool}=require('./toolPaths.cjs')
const {profiles,qualityLevels,videoProfile}=require('./videoProfiles.cjs')

/** Keep bounded diagnostics. Cancellation settles only after child streams
 * close, so cleanup can never race an encoder still writing the target. */
function ffmpeg(runtime,args,signal,options={}) {
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const child=spawn(nativeTool(runtime,'ffmpeg'),['-hide_banner','-nostdin','-n',...args],
      {windowsHide:true,stdio:[options.input?'pipe':'ignore','pipe','pipe']})
    let data='',diagnostic='',failure,kill
    const stop=()=>{
      child.kill('SIGTERM')
      kill=setTimeout(()=>child.kill('SIGKILL'),2000)
    }
    signal.addEventListener('abort',stop,{once:true})
    if(options.input) {
      child.stdin.on('error',e=>{failure=e})
      options.input(child.stdin)
    }
    child.stdout.on('data',b=>{if(options.count)options.count(b.length);else data=(data+b).slice(-262144)})
    child.stderr.on('data',b=>{diagnostic=(diagnostic+b).slice(-2048)})
    child.once('error',e=>{failure=e})
    child.once('close',code=>{
      clearTimeout(kill)
      signal.removeEventListener('abort',stop)
      if(signal.aborted)reject(signal.reason)
      else if(code!==0||failure)reject(new Error('Video encoder failed. '+(failure?.code??diagnostic.slice(-500))))
      else resolve(data)
    })
  })
}

const probes=new Map()
/** Report only combinations provided by the packaged binary. A missing
 * executable disables video independently of still and sequence output. */
function videoCapabilities(runtime) {
  if(!probes.has(runtime)) {
    const signal=AbortSignal.timeout(10000)
    probes.set(runtime,Promise.all(['-encoders','-muxers'].map(key=>ffmpeg(runtime,[key],signal)))
      .then(([encoders,muxers])=>{
        const has=name=>new RegExp('^\\s*\\S+\\s+'+name+'\\s','m').test(encoders)
        return profiles.filter(p=>has(p.encoder)&&new RegExp('^\\s*E\\s+'+p.format+'\\s','m').test(muxers))
          .map(p=>({format:p.format,codec:p.codec,audio:has(p.audio)}))
      }).catch(()=>{probes.delete(runtime);return []}))
  }
  return probes.get(runtime)
}

/** Check again before encoding. All paths are owned by the caller's job.
 * Video samples start at zero, independent of the selected source offset.
 * 2D uses a one-based imported archive, retained 3D jobs are zero-based. */
async function encodeVideo(runtime,source,target,format,options,signal) {
  const profile=videoProfile(format,options)
  const {width,height,frameCount,rate,directory,wav}=source
  if(width%2||height%2)throw new Error('Video requires even pixel dimensions.')
  const active=(await videoCapabilities(runtime)).find(p=>p.format===format&&p.codec===profile.codec)
  if(!active||wav&&!active.audio)throw new Error('This video or audio profile is unavailable in the packaged encoder.')
  const args=['-v','error','-xerror','-framerate',rate]
  if(source.input)args.push('-f','rawvideo','-pixel_format','rgba','-video_size',width+'x'+height,'-i','pipe:0')
  else args.push('-start_number',String(source.from??0),'-start_number_range','1',
    '-i',join(directory,source.imported?'frame%03d.png':'frame_%06d.png'))
  if(wav)args.push('-i',wav,'-map','0:v:0','-map','1:a:0','-c:a',profile.audio,'-b:a','192k','-ac','2')
  else args.push('-an','-frames:v',String(frameCount))
  args.push('-vf','format=gbrap,premultiply=inplace=1,format=yuv420p','-c:v',profile.encoder,'-threads','2')
  if(profile.codec==='hevc')args.push('-tag:v','hvc1','-x265-params','pools=none:frame-threads=2:log-level=error')
  if(profile.codec==='vp9')args.push('-deadline','good','-cpu-used','4')
  else args.push('-preset','fast','-movflags','+faststart')
  if(profile.bitrateKbps!==undefined)args.push('-b:v',profile.bitrateKbps+'k')
  else {
    args.push('-crf',String(qualityLevels[profile.quality]+(profile.codec==='vp9'?8:0)))
    if(profile.codec==='vp9')args.push('-b:v','0')
  }
  const started=performance.now()
  await ffmpeg(runtime,[...args,'-f',format,target],signal,{input:source.input})
  const encoded=performance.now()
  // Reopen and require every requested stream. Check actual decoded frames,
  // including partial outputs whose container header looks complete.
  const progress=await ffmpeg(runtime,['-v','error','-xerror','-i',target,'-map','0:v:0',...(wav?['-map','0:a:0']:[]),
    '-fps_mode','passthrough','-progress','pipe:1','-f','null','-'],signal)
  const frames=Array.from(progress.matchAll(/^frame=(\d+)/gm)).at(-1)
  if(Number(frames?.[1])!==frameCount)throw new Error('Incomplete video output.')
  let audioFrames
  if(wav&&source.audioFrames){
    let bytes=0
    await ffmpeg(runtime,['-v','error','-xerror','-i',target,'-map','0:a:0','-ac','2','-f','s16le','pipe:1'],signal,
      {count:n=>{bytes+=n}})
    audioFrames=bytes/4
    // AAC packets may add a final 1024-sample block of padding.
    if(!audioFrames||audioFrames<source.audioFrames-1||audioFrames>source.audioFrames+1024)
      throw Error('Unexpected decoded audio length.')
  }
  source.measured?.({encodeMs:encoded-started,verifyMs:performance.now()-encoded,audioFrames})
  return profile
}
module.exports={videoCapabilities,encodeVideo}
