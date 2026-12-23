const {join,dirname,basename,extname}=require('node:path')
const {mkdtemp,stat,realpath,rename,link,rm}=require('node:fs/promises')
const {randomUUID}=require('node:crypto')
const {ensureProjectDirectory,projectPath}=require('../project/files.cjs')
const {movieLimit,MOVIE_SECONDS}=require('./moviePlan.cjs')
const {videoProfile}=require('./videoProfiles.cjs')
const {recoverFrames,checkSpace}=require('./movieRecovery.cjs')
const {movieAudio}=require('./movieAudio.cjs')
const {openMoviePipe}=require('./moviePipe.cjs')
const {encodeVideo}=require('./videoEncoder.cjs')

/** Keep broker artifacts in the application-owned exports root. Resolve
 * every component without following symbolic links supplied as children. */
async function exportsRoot(profile) {
  let folder=await realpath(profile)
  for(const name of ['mcp','projects','exports']){
    await ensureProjectDirectory(folder,name)
    folder=projectPath(folder,name)
  }
  return folder
}

/** Validate the file transport before displaying a picker or opening files. */
function validateFile(request) {
  const {version,width,height,fps,frameCount,durationMs,startTimeMs,sampleRate,method,destination,repairFrom}=request
  const error=movieLimit(width,height,fps,frameCount,true)
  if(error)throw Error(error)
  if(version!==2||!['saved','direct'].includes(method)||!['sample','picker','exports'].includes(destination)||
    !Number.isFinite(startTimeMs)||startTimeMs<0||!Number.isFinite(durationMs)||durationMs<=0||durationMs>MOVIE_SECONDS*1000||
    Math.max(1,Math.ceil(durationMs/1000*fps-1e-9))!==frameCount||
    sampleRate!==undefined&&(![44100,48000].includes(sampleRate)||request.format==='webm'&&sampleRate!==48000)||
    repairFrom!==undefined&&(method!=='saved'||!Number.isSafeInteger(repairFrom)||repairFrom<0||repairFrom>=frameCount))
    throw Error('Invalid movie timing, audio or method.')
  return videoProfile(request.format,request)
}

/** Stage beside the destination. Only verified output can replace a picker
 * target. Broker output uses an exclusive link. Samples never publish files.
 * The existing IPC slot serializes calls. Dispose after settlement on every path. */
async function beginMovieFile({vendor,runtime,profile,pick,memory},request,signal) {
  const video=validateFile(request)
  const {width,height,fps,frameCount,durationMs,startTimeMs,sampleRate,method,destination}=request
  const sample=destination==='sample'
  const name=String(request.name||'Chorono').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,96)
  const target=destination==='picker'?await pick(name+'.'+video.format,video.format):
    join(sample?profile:await exportsRoot(profile),name+'-'+randomUUID()+'.'+video.format)
  if(!target)return null
  if(extname(target).toLowerCase()!=='.'+video.format)throw Error('Choose the selected movie extension.')
  signal.throwIfAborted()
  const audioFrames=sampleRate?Math.ceil(durationMs*sampleRate/1000):0
  const audioBytes=audioFrames?44+4*audioFrames:0
  await checkSpace(dirname(target),audioBytes+(video.bitrateKbps??0)*durationMs/8)
  const temp=await mkdtemp(join(dirname(target),'.chorono-video-'))
  const output=join(temp,'output.'+video.format)
  const wav=audioFrames?join(temp,'mix.wav'):undefined
  let pipe,audio,frames,cleanup,measures,started=false,peakBytes=0
  const sampleMemory=()=>{if(memory&&sample)peakBytes=Math.max(peakBytes,memory())}
  const dispose=()=>cleanup??=(async()=>{
    try{await pipe?.dispose()}finally{
      try{await audio?.dispose()}finally{await rm(temp,{recursive:true,force:true})}
    }
  })()
  try{
    if(method==='saved')frames=await recoverFrames(sample?temp:profile,vendor,request,signal)
    if(wav)audio=await movieAudio(wav,sampleRate,audioFrames,signal,sample)
    let cursor=frames?.resume??0
    const source={directory:frames?.directory,width,height,rate:String(fps),frameCount,wav,audioFrames,
      measured:result=>{measures=result}}
    const start=async()=>{
      if(started)return
      if(audio)await audio.finish()
      if(!frames)pipe=await openMoviePipe(runtime,source,output,video,signal)
      started=true
    }
    return {
      info:{resume:cursor,directory:sample?undefined:frames?.directory},
      async audio(offset,bytes){
        if(started||!audio)throw Error('Audio window unavailable.')
        await audio.put(offset,bytes)
      },
      async put(index,bytes,timeMs){
        signal.throwIfAborted()
        if(index!==cursor||index>=frameCount||!(bytes instanceof Uint8Array)||
          !Number.isFinite(timeMs)||Math.abs(timeMs-(startTimeMs+index/fps*1000))>1e-6)
          throw Error('Unexpected movie index or time.')
        if(!frames&&bytes.length!==width*height*4)throw Error('Expected one complete RGBA8 frame.')
        await start()
        if(frames)await frames.put(index,bytes)
        else await pipe.write(bytes)
        sampleMemory()
        cursor++
      },
      async finish(){
        signal.throwIfAborted()
        if(cursor!==frameCount)throw Error('Incomplete movie frames.')
        await start()
        if(frames){
          await frames.verify()
          await checkSpace(temp,0)
          await encodeVideo(runtime,source,output,video.format,video,signal)
        }else await pipe.finish()
        const movieBytes=(await stat(output)).size
        if(movieBytes<32)throw Error('Incomplete movie delivery.')
        signal.throwIfAborted()
        if(destination==='exports')await link(output,target)
        if(destination==='picker')await rename(output,target)
        return {...measures,peakBytes,frameCount,movieBytes,stagedBytes:frames?.bytes??0,audioBytes,
          codec:video.codec,format:video.format,path:sample?undefined:target,name:basename(target),sampleRate}
      },
      dispose
    }
  }catch(error){await dispose();throw error}
}
module.exports={beginMovieFile,validateFile}
