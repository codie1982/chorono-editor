const { constants } = require('node:fs')
const { lstat, mkdir, open, rename, rm, statfs } = require('node:fs/promises')
const { createHash } = require('node:crypto')
const { join } = require('node:path')
const { readBounded, writeAtomic } = require('../project/files.cjs')

/** Read from an owned handle without advancing its cursor. Each yielded chunk
 * owns its bytes until consumed and the caller retains the file handle. */
async function* readArtifact(file, signal) {
  let position = 0
  while (true) {
    signal.throwIfAborted()
    const buffer = Buffer.allocUnsafe(256 * 1024)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, position)
    if (!bytesRead) return
    position += bytesRead
    yield buffer.subarray(0, bytesRead)
  }
}

/** Keep at most one private update package. Partial downloads resume only with the
 * same strong CDN ETag and a matching byte range. All reads reject symlinks. */
class UpdateArtifact {
  #root
  #partial
  #pending
  #resume

  constructor(root, extension = 'zip') {
    this.#root = root
    this.#partial = join(root, 'download.partial')
    this.#pending = join(root, 'pending.' + extension)
    this.#resume = join(root, 'download.json')
  }

  /** Check whether startup can try a prepared package without starting a download. */
  async hasPending() {
    const entry = await lstat(this.#pending).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    return entry?.isFile() === true
  }

  /** Open and hash the exact file descriptor passed to the native installer.
   * The caller owns the returned open handle and closes it when done. */
  async verified(artifact, signal, path = this.#pending) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!file) return null
    let valid = false
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size !== artifact.size) return null
      const digest = createHash('sha512')
      for await (const chunk of readArtifact(file, signal)) digest.update(chunk)
      valid = digest.digest('base64') === artifact.sha512
      return valid ? file : null
    } finally { if (!valid) await file.close().catch(() => undefined) }
  }

  /** Reuse a verified package or download it once, publishing only complete,
   * hash-verified bytes. Interrupted strong-ETag transfers remain resumable. */
  async prepare(artifact, signal, onProgress) {
    await mkdir(this.#root, { recursive: true, mode: 0o700 })
    const cached = await this.verified(artifact, signal)
    if (cached) { await cached.close(); return }
    await rm(this.#pending, { force: true })
    const candidate = await this.verified(artifact, signal, this.#partial)
    if (candidate) {
      await candidate.close()
    } else {
      await this.#download(artifact, signal, onProgress)
      const complete = await this.verified(artifact, signal, this.#partial)
      if (!complete) {
        await this.clear()
        throw new Error('The downloaded update could not be verified.')
      }
      await complete.close()
    }
    await rename(this.#partial, this.#pending)
    await rm(this.#resume, { force: true })
  }

  /** Drop both prepared and partial bytes after withdrawal or policy failure. */
  async clear() {
    await Promise.all([this.#pending, this.#partial, this.#resume].map(path => rm(path, { force: true })))
  }

  /** Read a bounded resume record and the length of its corresponding file. */
  async #resumeInfo(artifact) {
    let file
    try {
      const record = JSON.parse(await readBounded(this.#resume, 2048))
      if (record.digest !== artifact.sha512 || !/^"[^"\r\n]{1,256}"$/.test(record.etag)) return null
      file = await open(this.#partial, constants.O_RDONLY | constants.O_NOFOLLOW)
      const stat = await file.stat()
      return stat.isFile() && stat.size > 0 && stat.size < artifact.size ? { etag: record.etag, size: stat.size } : null
    } catch { return null }
    finally { await file?.close() }
  }

  /** Stream identity-encoded bytes directly to disk, bounding payload length
   * even if the CDN omits Content-Length or misstates a response. */
  async #download(artifact, signal, onProgress) {
    let resume = await this.#resumeInfo(artifact)
    const request = (partial) => fetch(artifact.url, {
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(20 * 60_000)]),
      headers: { 'Accept-Encoding': 'identity', ...(partial ? {
        Range: `bytes=${partial.size}-`, 'If-Range': partial.etag,
      } : {}) },
    })
    let response = await request(resume)
    let total = resume?.size ?? 0
    try {
      if (resume && (response.status !== 206 || response.headers.get('etag') !== resume.etag ||
        response.headers.get('content-range') !== `bytes ${total}-${artifact.size - 1}/${artifact.size}`)) {
        if (response.status !== 200) {
          await response.body?.cancel()
          response = await request(null)
        }
        resume = null
        total = 0
      }
      if (response.status !== (resume ? 206 : 200) || !response.body ||
          ![null, 'identity'].includes(response.headers.get('content-encoding'))) throw new Error('The update package is not available.')
      const length = response.headers.get('content-length')
      if (length !== null && Number(length) !== artifact.size - total) throw new Error('The update package has an unexpected size.')
      const space = await statfs(this.#root, { bigint: true })
      if (space.bavail * space.bsize < BigInt(artifact.size - total)) throw new Error('Free disk space before downloading the update.')

      if (!resume) {
        await rm(this.#resume, { force: true })
        await rm(this.#partial, { force: true })
        const etag = response.headers.get('etag')
        if (etag && /^"[^"\r\n]{1,256}"$/.test(etag)) await writeAtomic(this.#resume, JSON.stringify({ digest: artifact.sha512, etag }))
      }
      const file = await open(this.#partial, constants.O_NOFOLLOW | constants.O_WRONLY |
        (resume ? constants.O_APPEND : constants.O_CREAT | constants.O_EXCL), 0o600)
      try {
        let last = 0
        for await (const chunk of response.body) {
          signal.throwIfAborted()
          total += chunk.length
          if (total > artifact.size) throw new Error('The update package exceeds the published size.')
          let written = 0
          while (written < chunk.length) {
            const { bytesWritten } = await file.write(chunk, written, chunk.length - written)
            if (!bytesWritten) throw new Error('The update package could not be written to disk.')
            written += bytesWritten
          }
          if (Date.now() - last >= 250) { last = Date.now(); onProgress(total) }
        }
        await file.sync()
        if (total !== artifact.size) throw new Error('The update download was interrupted.')
        onProgress(total)
      } finally { await file.close().catch(() => undefined) }
    } finally { if (response.body && !response.body.locked) await response.body.cancel().catch(() => undefined) }
  }
}

module.exports = { UpdateArtifact, readArtifact }
