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
/** Save-only verification memo. Never cache bytes, reads, exports or copies.
 * A batch is serialized with project activation. Identity and change time
 * protect against replacement and rewrites that restore mtime. */
class VerifiedFrames {
  #known=new Map()

  /** Drop all hints when the active project changes. */
  clear(){ this.#known.clear() }

  /** Revalidate the full path, including symlink checks, even on a hit. */
  async #stamp(root,digest) {
    const stat=await require('node:fs/promises').lstat(mediaPath(root,digest),{bigint:true})
    if(!stat.isFile()) throw Error('Invalid sequence frame.')
    return [root,stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('|')
  }

  /** Count payload bytes re-read for diagnostics. Files changed during
   * verification cannot authorize publication of this revision. */
  async check(root,digest) {
    const stamp=await this.#stamp(root,digest)
    if(this.#known.get(digest)===stamp) return 0
    this.#known.delete(digest)
    const bytes=await readSequenceFrame(root,digest)
    if(stamp!==await this.#stamp(root,digest)) throw Error('Sequence frame changed during save.')
    if(this.#known.size>=4096) this.#known.delete(this.#known.keys().next().value)
    this.#known.set(digest,stamp)
    return bytes.length
  }
}
module.exports={readSequenceFrame,writeSequenceFrame,VerifiedFrames}
