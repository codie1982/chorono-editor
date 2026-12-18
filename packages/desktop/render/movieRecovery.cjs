const {createHash}=require('node:crypto')
const {join}=require('node:path')
const {opendir,realpath,stat,unlink,statfs}=require('node:fs/promises')
const {ensureProjectDirectory,projectPath,readBounded,writeAtomic}=require('../project/files.cjs')

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const maxPNG=72*1024**2

/** Check writable space on the volume actually receiving the next write.
 * This is a guard, not a guarantee against concurrent writers or quotas. */
async function checkSpace(path,bytes,inspect=statfs) {
  const {bavail,bsize}=await inspect(path)
  if(bavail*bsize<bytes+32*1024**2)throw Error('Low disk space. Free space and retry the same delivery.')
}

/** Never accept renderer paths. The source digest includes all visual settings.
 * Native dimensions, time base and count also distinguish incompatible runs. */
async function recoveryRoot(profile,key) {
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid recovery identifier.')
  const root=await realpath(profile)
  await ensureProjectDirectory(root,'movie-frames')
  const folder=projectPath(root,'movie-frames')
  await ensureProjectDirectory(folder,key)
  return projectPath(folder,key)
}

/** Read or remove only generated frame pairs inside one selected recovery set.
 * Unknown files and delivered movies are never part of this operation. */
async function recoveryInfo(profile,key,clear=false) {
  const path=await recoveryRoot(profile,key)
  let bytes=0,frames=0
  for await(const item of await opendir(path)){
    if(!item.isFile()||!/^frame_\d{6}\.png(?:\.json)?$/.test(item.name))continue
    const file=projectPath(path,item.name)
    if(clear)await unlink(file)
    else {
      bytes+=(await stat(file)).size
      if(item.name.endsWith('.png'))frames++
    }
  }
  return {path,bytes,frames}
}

/** A pair of atomic writes publishes pixels before their receipt. A crash can
 * invalidate the current frame, never promote unverified bytes. Reuse only a
 * verified prefix. A manual repair regenerates the entire dependent suffix. */
async function recoverFrames(profile,vendor,request,signal) {
  const {width,height,fps,frameCount,startTimeMs,sourceKey,repairFrom}=request
  const directory=await recoveryRoot(profile,sourceKey)
  const file=i=>join(directory,vendor.frameName(i))
  const receipt=(index,bytes)=>({version:1,sourceKey,width,height,fps,frameCount,index,
    timeMs:startTimeMs+index/fps*1000,size:bytes.length,hash:digest(bytes)})
  const verify=async index=>{
    signal.throwIfAborted()
    const meta=await readBounded(file(index)+'.json',1024)
    const png=await readBounded(file(index),maxPNG)
    if(meta.toString()!==JSON.stringify(receipt(index,png)))throw Error('Frame checksum or source mismatch.')
    vendor.checkPNG(png,width,height)
    return png.length
  }
  let next=0,bytes=0
  while(next<(repairFrom??frameCount)){
    try{bytes+=await verify(next)}catch(error){
      signal.throwIfAborted()
      if(error.code && error.code!=='ENOENT')throw error
      break
    }
    next++
  }
  return {directory,resume:next,get bytes(){return bytes},
    async put(index,png){
      signal.throwIfAborted()
      if(index!==next||next>=frameCount||!(png instanceof Uint8Array)||png.length>maxPNG)
        throw Error('Expected the next recovery PNG.')
      vendor.checkPNG(Buffer.from(png.buffer,png.byteOffset,png.length),width,height)
      await checkSpace(directory,png.length)
      await writeAtomic(file(index),png)
      await writeAtomic(file(index)+'.json',JSON.stringify(receipt(index,png)))
      bytes+=png.length
      next++
    },
    async verify(){
      if(next!==frameCount)throw Error('Missing recovery frames.')
      for(let i=0;i<next;i++){
        try{await verify(i)}catch(error){signal.throwIfAborted();throw Error('Invalid saved frame #'+(i+1)+'. Retry to regenerate it.',{cause:error})}
      }
    }}
}
module.exports={checkSpace,recoverFrames,recoveryInfo,recoveryRoot}
