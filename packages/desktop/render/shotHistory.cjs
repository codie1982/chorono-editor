const {createHash}=require('node:crypto')

/** Frozen Linear v5 video poses share one private GPU history per job.
 * Stills, other profiles and CPU execution keep their previous lifetimes. */
function gpuSequence({settings,frameCount}){
  return frameCount>1 && settings.device==='gpu' && settings.renderer==='gpu-webgl2' &&
    settings.shader==='toon' && settings.toonProfile==='linear'
}

/** Verified frames before a cut are independent. A partially rendered shot
 * needs fresh history from its own first pose, even if its prefix is intact. */
function resumeFrame(state,verified){
  if(!Number.isSafeInteger(verified)||verified<0||verified>state.frameCount)throw Error('Invalid verified frame count.')
  if((!state.settings.history && !state.settings.transport?.temporal && !gpuSequence(state))||verified===state.frameCount)return verified
  let start=0
  for(const shot of state.shots??[]){
    if(verified<start+shot.frameCount)return start
    start+=shot.frameCount
  }
  if(state.shots?.length)throw Error('Incomplete shot ranges.')
  return 0
}

/** Give adjacent shots separate identities, even when reusing the same camera.
 * The private scratch file belongs to one queue run, never a user-supplied path. */
function shotHistory(state,index,file){
  let start=0, shot
  for(const row of state.shots??[]){
    if(index<start+row.frameCount){shot=row;break}
    start+=row.frameCount
  }
  if(index<0||index>=state.frameCount||(state.shots?.length&&!shot))throw Error('Invalid shot history index.')
  const token=createHash('sha256').update(JSON.stringify([state.id,state.revision,state.modelSourceHash,
    state.rendererVersion,state.settings,state.fps,state.cameraId,start,shot])).digest('hex')
  if(state.settings.transport?.temporal)
    return {file,spec:{version:1,method:'pbr-denoise',cut:index===start,index:index-start,token}}
  return {file,spec:{...state.settings.history,cut:index===start,token}}
}
module.exports={shotHistory,resumeFrame,gpuSequence}
