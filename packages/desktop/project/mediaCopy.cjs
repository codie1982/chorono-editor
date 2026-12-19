const { mkdir, mkdtemp, realpath, rm } = require('node:fs/promises')
const { randomUUID } = require('node:crypto')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { readModel, writeModel } = require('./modelMedia.cjs')
const { readSequenceFrame, writeSequenceFrame } = require('./sequenceMedia.cjs')

const adapters = {
  model: { read: readModel, write: writeModel },
  frame: { read: readSequenceFrame, write: writeSequenceFrame },
}

/** Validate a renderer request before using its digest in a native media path. */
function mediaAdapter(kind, digest) {
  if (!Object.hasOwn(adapters, kind) || typeof kind !== 'string' ||
      typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid project media reference.')
  return adapters[kind]
}

/** One in-flight folder copy per serial project broker. Newly encoded bytes
 * occupy a private temporary directory. Existing assets are borrowed from the
 * original active folder. Only verified content is copied to the destination
 * before the manifest is published. No renderer-supplied filesystem paths. */
class MediaCopy {
  #pending

  /** Bind the opaque token to the source that was active at acquisition. */
  async begin(active) {
    if (this.#pending) throw Error('A project copy is already running.')
    const key = randomUUID()
    const root = await mkdtemp(join(await realpath(tmpdir()), 'chorono-media-'))
    try { await mkdir(join(root, 'assets')) }
    catch (error) { await rm(root, { recursive: true, force: true }); throw error }
    this.#pending = { key, active, root, items: new Map() }
    return key
  }

  /** Stage a new item or remember a hash from the active project's history. */
  async stage(key, active, kind, digest, bytes) {
    const adapter = mediaAdapter(kind, digest)
    const copy = this.#pending
    if (copy?.key !== key || !copy || copy.active !== active) throw Error('Project copy expired.')
    if (bytes !== undefined) await adapter.write(copy.root, digest, bytes)
    const source = bytes === undefined ? active?.folder : copy.root
    if (!source) throw Error('Open the source project to copy its media.')
    copy.items.set(kind + digest, { adapter, digest, source })
  }

  /** Verify each source again when writing to the new, unpublished project. */
  async publish(key, active, target) {
    const copy = this.#pending
    if (!copy || key !== copy.key || copy.active !== active) throw Error('Project copy expired.')
    for (const { adapter, digest, source } of copy.items.values()) {
      await adapter.write(target, digest, await adapter.read(source, digest))
    }
  }

  /** Dispose the private staging directory when the owning window closes. */
  dispose() { return this.end(this.#pending?.key) }

  /** A stale cancellation must never remove another operation's files. */
  async end(key) {
    if (!this.#pending || this.#pending.key !== key) return
    const { root } = this.#pending
    this.#pending = undefined
    await rm(root, { recursive: true, force: true })
  }
}
module.exports = { MediaCopy, mediaAdapter }
