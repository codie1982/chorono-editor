const {createHash}=require('node:crypto')

/** Verified frames before a cut are independent. A partially rendered shot
 * needs fresh history from its own first pose, even if its prefix is intact. */
function resumeFrame(state,verified){
  if(!Number.isSafeInteger(verified)||verified<0||verified>state.frameCount)throw Error('Invalid verified frame count.')
  if(!state.settings.history||verified===state.frameCount)return verified
  let start=0
  for(const shot of state.shots??[]){
    if(verified<start+shot.frameCount)return start
    start+=shot.frameCount
  }
  if(state.shots?.length)throw Error('Incomplete contour shot ranges.')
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
  if(index<0||index>=state.frameCount||(state.shots?.length&&!shot))throw Error('Invalid contour history index.')
  const token=createHash('sha256').update(JSON.stringify([state.id,state.revision,state.modelSourceHash,
    state.rendererVersion,state.settings,state.fps,state.cameraId,start,shot])).digest('hex')
  return {file,spec:{...state.settings.history,cut:index===start,token}}
}
module.exports={shotHistory,resumeFrame}
