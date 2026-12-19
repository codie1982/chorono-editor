const {createHash}=require('node:crypto')
const {existsSync}=require('node:fs')
const {ensureProjectDirectory,projectPath,readBounded,writeAtomic}=require('./files.cjs')
const {requireSpace}=require('./capacity.cjs')
const folder='assets/render-sequences'
const limit=96*1024**2
const signature=Buffer.from([137,80,78,71,13,10,26,10])

/** The caller supplies an active project root. Only immutable content names
 * cross IPC. Reject links in the folder and at the final component. */
function mediaPath(root,digest,missing=false) {
  if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw Error('Invalid render frame identifier.')
  return projectPath(root,folder+'/'+digest+'.png',missing)
}

/** Verify before publishing and on every read. Never repair a changed file
 * implicitly, since earlier project versions can still reference its name. */
function verify(bytes,digest) {
  if(!(bytes instanceof Uint8Array) || bytes.length<33 || bytes.length>limit ||
    !Buffer.from(bytes.buffer,bytes.byteOffset,8).equals(signature) ||
    createHash('sha256').update(bytes).digest('hex')!==digest)
    throw Error('Damaged project render frame.')
}

/** Read only one referenced PNG, bounded independently of scene JSON. */
async function readSequenceFrame(root,digest) {
  const bytes=await readBounded(mediaPath(root,digest),limit)
  verify(bytes,digest)
  return bytes
}

/** A cancelled save may leave a reusable verified frame, never a partial
 * manifest. Existing content is rechecked instead of overwritten. */
async function writeSequenceFrame(root,digest,bytes) {
  verify(bytes,digest)
  await ensureProjectDirectory(root,folder)
  const target=mediaPath(root,digest,true)
  if(!existsSync(target)) {
    await requireSpace(root,bytes.length)
    try { await writeAtomic(target,bytes,{exclusive:true}); return }
    catch(error) { if(error.code!=='EEXIST')throw error }
  }
  await readSequenceFrame(root,digest)
}
module.exports={readSequenceFrame,writeSequenceFrame}
