const {encodeVideo}=require('./videoEncoder.cjs')

/** Keep one FFmpeg process open and wait for each write callback. A failed
 * encoder always settles both startup and any pending write. The owner aborts
 * the shared signal before disposal if frames are incomplete. */
async function openMoviePipe(runtime,source,target,profile,signal) {
  let input,failed,ready,rejectStartup
  const startup=new Promise((resolve,reject)=>{ready=resolve;rejectStartup=reject})
  const settled=encodeVideo(runtime,{...source,input:stream=>{input=stream;ready()}},
    target,profile.format,profile,signal).catch(error=>{failed=error;rejectStartup(error)})
  await startup
  return {
    async write(bytes){
      signal.throwIfAborted()
      if(failed)throw failed
      await new Promise((resolve,reject)=>input.write(bytes,error=>error?reject(error):resolve()))
      if(failed)throw failed
    },
    async finish(){
      input.end()
      await settled
      if(failed)throw failed
    },
    async dispose(){input.destroy();await settled}
  }
}
module.exports={openMoviePipe}
