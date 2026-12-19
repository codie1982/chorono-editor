const { open, rename, unlink } = require('node:fs/promises')
const { randomUUID, createHash } = require('node:crypto')
const { existsSync } = require('node:fs')
const { join } = require('node:path')
const { projectPath, readBounded, writeAtomic } = require('../project/files.cjs')

const { requireSpace } = require('../project/capacity.cjs')
const MiB = 1024 ** 2
const ordinaryLimit = 16 * MiB
const { profile } = require('../project/modelMemory.cjs')
const sourceLimit = 2 * 1024 * MiB
const chunkSize = MiB

/** Content identity for a private, immutable section of one job's source. */
function digest(bytes) { return createHash('sha256').update(bytes).digest('hex') }

/** Separate the variable-length pose JSON before cutting the BIN payload.
 * A changed camera, bone or light can shift the JSON by any multiple of four
 * without changing a single geometry or texture block. Preserve all padding.
 * Dense captures require precisely a JSON and BIN chunk in GLB 2. */
function binaryOffset(bytes) {
  const offset = 28 + bytes.readUInt32LE(12)
  if (bytes.readUInt32LE(4) !== 2 || offset % 4 || offset > bytes.length - 4 ||
      bytes.readUInt32LE(16) !== 0x4e4f534a || bytes.readUInt32LE(offset - 4) !== 0x004e4942 ||
      bytes.readUInt32LE(offset - 8) !== bytes.length - offset || bytes.length % 4)
    throw Error('Expected a self-contained GLB 2 pose with one binary chunk.')
  return offset
}

/** One serialized capture stream, disposed with the job. The set contains
 * hashes only. Write each distinct block once and charge the physical payload
 * and indices against the job storage budget before any writes. A partial
 * capture is never submitted. Frames up to 16 MiB keep the old file layout. */
class PoseStorage {
  #saved = new Set()
  #bytes = 0
  #limit

  constructor(limit = sourceLimit) { this.#limit = limit }

  /** Copy the IPC input before yielding. Only project CPU jobs admit a larger
   * pose. Return the original, complete GLB hash for normal replay validation. */
  async put(directory, name, input, dense, signal, available = Infinity) {
    signal.throwIfAborted()
    const limit = dense ? profile().folderInput : ordinaryLimit
    if (!(input instanceof Uint8Array) || input.length < 20 || input.length > limit)
      throw Error('Expected a GLB pose up to ' + limit / MiB + ' MiB.')
    const bytes = Buffer.from(input)
    if (bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(8) !== bytes.length)
      throw Error('Expected a self-contained GLB pose.')
    const parts = [], missing = new Map()
    let data = bytes
    if (bytes.length > ordinaryLimit) {
      const offset = binaryOffset(bytes)
      for (let start = 0; start < bytes.length;) {
        const end = Math.min(start + chunkSize, start < offset ? offset : bytes.length)
        const chunk = bytes.subarray(start, end)
        const key = digest(chunk)
        parts.push(key)
        if (!this.#saved.has(key)) missing.set(key, chunk)
        start = end
      }
      data = Buffer.from(JSON.stringify({ version: 1, size: bytes.length, parts }))
    }
    let cost = data.length
    for (const chunk of missing.values()) cost += chunk.length
    if (this.#bytes + cost > this.#limit) throw Error('The captured sources exceed the available storage budget.')
    if (cost > available) throw Error('Insufficient disk space after reserving queued frames.')
    await requireSpace(directory, cost)
    for (const [key, chunk] of missing) {
      signal.throwIfAborted()
      await writeAtomic(projectPath(directory, key + '.block', true), chunk, { exclusive: true })
      this.#saved.add(key)
      this.#bytes += chunk.length
    }
    signal.throwIfAborted()
    await writeAtomic(projectPath(directory, parts.length ? name + '.pose' : name, true), data)
    this.#bytes += data.length
    return digest(bytes)
  }
}

/** Resolve a legacy GLB or a job-private block index. Neither accepts a path
 * from the manifest. Links and missing entries fail before render or retry. */
function poseFile(directory, name) {
  return projectPath(directory, existsSync(join(directory, name)) ? name : name + '.pose')
}

/** Restore at most one complete frame in the caller's temporary directory.
 * Bound all reads and reject malformed indices and changed blocks. RenderJobs
 * checks the full original SHA-256 before passing the result to the importer.
 * The caller owns cleanup of the temporary directory on all outcomes. */
async function materializePose(directory, name, temporary, signal) {
  const path = poseFile(directory, name)
  if (!path.endsWith('.pose')) return path
  const denseLimit = profile().folderInput
  const index = JSON.parse(await readBounded(path, 1024 + 70 * (denseLimit / chunkSize + 1)))
  if (index.version !== 1 || !Number.isInteger(index.size) || index.size <= ordinaryLimit || index.size > denseLimit ||
      !Array.isArray(index.parts) || index.parts.length > denseLimit / chunkSize + 1)
    throw Error('Invalid project GLB pose index.')
  await requireSpace(temporary, index.size)
  const result = join(temporary, name)
  const staged = join(temporary, randomUUID() + '.partial')
  const file = await open(staged, 'wx', 0o600)
  try {
    try {
      let offset = 0
      for (const key of index.parts) {
        signal.throwIfAborted()
        if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid project GLB block identifier.')
        const part = await readBounded(projectPath(directory, key + '.block'), chunkSize)
        if (!part.length || offset + part.length > index.size || digest(part) !== key)
          throw Error('A captured GLB block changed on disk.')
        await file.writeFile(part, { signal })
        offset += part.length
      }
      if (offset !== index.size) throw Error('Missing project GLB pose data.')
      signal.throwIfAborted()
    } finally { await file.close() }
    await rename(staged, result)
    return result
  } catch (error) {
    await unlink(staged).catch(() => {})
    throw error
  }
}

module.exports = { PoseStorage, poseFile, materializePose }
