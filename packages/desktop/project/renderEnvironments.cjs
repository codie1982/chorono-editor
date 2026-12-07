const { existsSync } = require('node:fs')
const { mkdir, realpath } = require('node:fs/promises')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { projectPath, readBounded, writeAtomic } = require('./files.cjs')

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

  async source(hash, root) {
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
  async mirror(root, scene, historyHashes = []) {
    const hashes = new Set([...scene.layers, ...(scene.projectModelScenes ?? [])]
      .map(layer => layer.model3d?.renderEnvironment?.hdrHash).filter(Boolean))
    for (const hash of historyHashes) hashes.add(hash)
    const missing = []
    for (const hash of hashes) {
      const destination = projectPath(root, `assets/other/${this.#filename(hash)}`, true)
      if (existsSync(destination)) continue
      const source = await this.source(hash)
      if (source) await writeAtomic(destination, await readBounded(source, 64 * 1024 ** 2))
      else missing.push(hash)
    }
    return missing
  }

  #filename(hash) {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid HDR environment reference.')
    return `chorono-hdr-${hash}.hdr`
  }
}

module.exports = { RenderEnvironments }
