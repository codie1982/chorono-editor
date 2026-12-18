const {copyFile,lstat,mkdtemp,rename,rm}=require('node:fs/promises')
const {dirname,join}=require('node:path')

/** Accept only full integer, zero-based ranges over a verified retained job. */
function rangeOf(total,request) {
  const from=request?.from??0, count=request?.count??total
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(count)||from<0||count<1||from+count>total)
    throw new Error('Choose a valid output frame range.')
  return {from,count}
}

/** Never merge frames into an existing directory, including an empty one. */
async function checkNewDirectory(path) {
  try { await lstat(path) } catch(error) { if(error.code==='ENOENT')return; throw error }
  throw new Error('This sequence folder exists. Choose a new name or another location.')
}

/** Publish only after the final verified frame is copied. The temporary
 * directory is on the destination volume and is owned by this operation. */
async function writeSequenceFolder(target,source,frameName,signal) {
  return publishFolder(target,signal,async temporary=>{
    for(let i=0;i<source.frameCount;i++) {
      signal.throwIfAborted()
      await copyFile(await source.frame(i),join(temporary,frameName(i)))
    }
  })
}

/** Stage all entries on one volume and publish the finished directory once. */
async function publishFolder(target,signal,write) {
  await checkNewDirectory(target)
  const temporary=await mkdtemp(join(dirname(target),'.chorono-frames-'))
  try {
    await write(temporary)
    await checkNewDirectory(target)
    signal.throwIfAborted()
    await rename(temporary,target)
  } catch(error) {
    await rm(temporary,{recursive:true,force:true})
    throw error
  }
}
module.exports={publishFolder,rangeOf,writeSequenceFolder}
