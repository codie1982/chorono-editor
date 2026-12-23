const { existsSync } = require('node:fs')
const { mkdir, realpath } = require('node:fs/promises')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { projectPath, readBounded, writeAtomic } = require('./files.cjs')

/** Verify an HDR file at the project boundary. Keep the byte cap identical
 * to the picker. Decode and color validation remain with the native reader. */
async function readEnvironment(file, hash) {
  const bytes = await readBounded(file, 64 * 1024 ** 2)
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('HDRI hash mismatch.')
  return bytes
}

/** Own HDRI files picked in an unsaved draft and mirror references when a
 * folder project is created or saved. Filenames are a content hash. */
class RenderEnvironments {
  constructor(profile) { this.directory = join(profile, 'render-environments') }

  async add(bytes, hash) {
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('HDRI hash mismatch.')
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const root = await realpath(this.directory)
    await writeAtomic(projectPath(root, this.#filename(hash), true), bytes)
  }

  /** Return a verified project path, falling back to the local picker cache. */
  async source(hash, root) {
    const path = await this.#locate(hash, root)
    if (path) await readEnvironment(path, hash)
    return path
  }

  /** Resolve canonical names only. Callers verify the bytes before use. */
  async #locate(hash, root) {
    const filename = this.#filename(hash)
    if (root) {
      const local = projectPath(root, `assets/other/${filename}`, true)
      if (existsSync(local)) return local
    }
    if (!existsSync(this.directory)) return undefined
    const draft = projectPath(await realpath(this.directory), filename, true)
    return existsSync(draft) ? draft : undefined
  }

  /** Copy each locally available content-addressed HDR once. Optional history
   * references come from the renderer's committed source traversal. Missing
   * local files are returned so a caller can require a complete archive. */
  async mirror(root, scene, historyHashes = [], copyFrom) {
    const hashes = new Set()
    // Serialized inactive scenes are independent of the active viewport.
    // Walk only the documented workspace level, never arbitrary JSON.
    const collect = value => {
      for (const item of [...(value?.layers ?? []), ...(value?.projectModelScenes ?? [])]) {
        const hash = item.model3d?.renderEnvironment?.hdrHash
        if (hash) hashes.add(hash)
      }
    }
    collect(scene)
    for (const entry of scene.editorSession?.workspace2D?.scenes ?? []) collect(entry.present)
    for (const hash of historyHashes) hashes.add(hash)
    const missing = []
    for (const hash of hashes) {
      const destination = projectPath(root, `assets/other/${this.#filename(hash)}`, true)
      if (existsSync(destination)) {
        await readEnvironment(destination, hash)
        continue
      }
      const source = await this.#locate(hash, copyFrom)
      if (!source) { missing.push(hash); continue }
      const bytes = await readEnvironment(source, hash)
      if (!await writeAtomic(destination, bytes, { exclusive:true })) await readEnvironment(destination, hash)
    }
    return missing
  }

  #filename(hash) {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid HDR environment reference.')
    return `chorono-hdr-${hash}.hdr`
  }
}

module.exports = { RenderEnvironments }
