const {open}=require('node:fs/promises')
const {validateMix}=require('./audioPayload.cjs')

/** Append exact, ordered stereo PCM windows. Only the first header survives.
 * Silence is legal between clips but not across the complete movie. */
async function movieAudio(path,rate,frames,signal,allowSilence=false) {
  const file=await open(path,'wx',0o600)
  let cursor=0,audible=false
  return {
    async put(offset,chunk){
      signal.throwIfAborted()
      const count=(chunk?.byteLength-44)/4
      if(!(chunk instanceof Uint8Array)||offset!==cursor||!Number.isInteger(count)||count<1||
        count>rate*10||cursor+count>frames)throw Error('Invalid audio window.')
      validateMix(chunk,rate,true)
      const pcm=chunk.subarray(44)
      audible ||= pcm.some(byte=>byte!==0)
      if(!cursor){
        const header=Buffer.from(chunk.subarray(0,44))
        header.writeUInt32LE(frames*4+36,4)
        header.writeUInt32LE(frames*4,40)
        await file.writeFile(header,{signal})
      }
      await file.writeFile(pcm,{signal})
      cursor+=count
    },
    async finish(){
      if(cursor!==frames||(!allowSilence&&!audible))throw Error('Missing or silent movie audio.')
      await file.close()
    },
    dispose:()=>file.close()
  }
}
module.exports={movieAudio}
