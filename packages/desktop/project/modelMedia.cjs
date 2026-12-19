const { existsSync } = require('node:fs')
const { ensureProjectDirectory, projectPath, readBounded, writeAtomic } = require('./files.cjs')
const { sourceRevision } = require('./sourceRevision.cjs')
const { requireSpace } = require('./capacity.cjs')
const { profile } = require('./modelMemory.cjs')

/** Validate the container before storage. Accessor, material and decoded
 * working set checks remain the responsibility of the Editor loader. */
function check(bytes, digest) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 20 || bytes.length > profile().folderInput)
    throw Error('Invalid project model size for this memory profile.')
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length)
  if (data.readUInt32LE(0) !== 0x46546c67 || data.readUInt32LE(4) !== 2 ||
      data.readUInt32LE(8) !== data.length || sourceRevision(data) !== digest)
    throw Error('Missing or damaged project model.')
}

/** Resolve only a content name relative to the adopted project. */
function modelPath(root, digest, create = false) {
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid model identifier.')
  return projectPath(root, 'assets/models/' + digest + '.glb', create)
}

/** Read and authenticate a single GLB, independently of the JSON ceiling. */
async function readModel(root, digest) {
  const data = await readBounded(modelPath(root, digest), profile().folderInput)
  check(data, digest)
  return new Uint8Array(data)
}

/** Publish an immutable model before the manifest. Never overwrite an
 * existing file, even if that file is damaged or a concurrent save won. */
async function writeModel(root, digest, bytes) {
  check(bytes, digest)
  await ensureProjectDirectory(root, 'assets/models')
  const target = modelPath(root, digest, true)
  if (!existsSync(target)) {
    await requireSpace(root, bytes.byteLength)
    try { await writeAtomic(target, bytes, { exclusive: true }); return }
    catch (error) { if (error.code !== 'EEXIST') throw error }
  }
  await readModel(root, digest)
}
module.exports = { readModel, writeModel }
