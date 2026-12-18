const { createHash, randomUUID } = require('node:crypto')
const { mkdir, mkdtemp, open, unlink, link } = require('node:fs/promises')
const { join } = require('node:path')
const { bounded } = require('./account.cjs')

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const job = '/jobs/(' + uuid + ')'
const paths = {
  GET: new RegExp('^(?:/events|/jobs|/capabilities|' + job + '(?:/frames/([0-9]{1,4})|/artifacts/(video[.]mp4|frames[.]zip|frame_[0-9]{6}[.]png))?)$'),
  PUT: new RegExp('^' + job + '/inputs/0$'),
  POST: new RegExp('^(?:/jobs|' + job + '/(?:submit|cancel))$'),
}

/** Narrow IPC boundary. No renderer-supplied URL, bearer, header map or filesystem path.
 * SSE is pulled one chunk at a time. Files are published only after validation. */
function renderBridge(account, downloads, reveal) {
  const streams = new Map(), folders = new Map()
  const check = (owner, epoch) => {
    if (!owner || account.epoch() !== epoch || account.state().profile?.id !== owner) throw Error('The account changed.')
  }
  const reset = () => {
    for (const stream of streams.values()) stream.abort()
    streams.clear()
    folders.clear()
  }

  /** A newly-created private directory isolates each job and each account. */
  async function save(id, name, chunks, expected, verify) {
    verify()
    if (!folders.has(id)) {
      const parent = join(downloads(), 'Chorono')
      folders.set(id, mkdir(parent, { recursive: true }).then(() => mkdtemp(join(parent, id.slice(0,8) + '-'))))
    }
    const dir = await folders.get(id)
    const temp = join(dir, randomUUID() + '.part')
    const dest = join(dir, name)
    const handle = await open(temp, 'wx', 0o600)
    try {
      const hash = createHash('sha256')
      let size = 0
      for await (const chunk of chunks) {
        verify()
        size += chunk.length
        if (size > expected.bytes) throw Error('Render download exceeds the declared size.')
        hash.update(chunk)
        await handle.writeFile(chunk)
      }
      if (size !== expected.bytes || hash.digest('hex') !== expected.sha256) throw Error('Render download verification failed.')
      await handle.close()
      verify()
      try { await link(temp, dest) }
      catch (error) {
        if (error.code !== 'EEXIST') throw error
        // A retry must never replace an earlier frame or a user-edited file.
        const existing = await open(dest, 'r')
        const saved = createHash('sha256')
        try { for await (const chunk of existing.createReadStream()) saved.update(chunk) }
        finally { await existing.close() }
        if (saved.digest('hex') !== expected.sha256) throw Error('The destination file has changed.')
      }
      verify()
    } finally { await handle.close(); await unlink(temp).catch(() => {}) }
  }

  /** Check the signed-in profile before sending, on every pull and before file publication. */
  async function renderRequest(owner, message) {
    const { id, method, path, body, key, cursor, artifact, saveFrame } = message
    const epoch = account.epoch()
    const verify = () => check(owner, epoch)
    verify()
    const match = Object.hasOwn(paths, method) && paths[method].exec(path)
    if (!match || typeof path !== 'string' || typeof id !== 'string' || streams.has(id) || streams.size >= 8) throw Error('Invalid render request.')
    const headers = {}
    if (method === 'PUT') {
      if (!(body instanceof Uint8Array) || body.length < 20 || body.length > 256 * 1024 * 1024) throw Error('Invalid scene.')
      headers['Content-Type'] = 'application/octet-stream'
    } else if (method === 'POST' && path === '/jobs') {
      if (typeof body !== 'string' || body.length > 16384 || !/^[a-zA-Z0-9_-]{8,128}$/.test(key)) throw Error('Invalid job.')
      headers['Content-Type'] = 'application/json'
      headers['Idempotency-Key'] = key
    } else if (body !== undefined) throw Error('Unexpected render body.')
    if (path === '/events') {
      headers.Accept = 'text/event-stream'
      if (cursor && new RegExp('^' + uuid + '$').test(cursor)) headers['Last-Event-ID'] = cursor
    }
    const controller = new AbortController()
    const abort = () => controller.abort()
    streams.set(id, { abort })
    let retained = false
    try {
      const response = await account.request('/render' + path, { method, headers, body, signal: controller.signal }, owner)
      verify()
      const status = response.status
      if (!response.ok) { await response.body?.cancel(); return { status } }
      if (path === '/events') {
        const reader = response.body.getReader()
        streams.set(id, { abort, reader, verify })
        retained = true
        return { status, stream: true }
      }
      const [, jobId, frame, filename] = match
      if (filename) {
        if (artifact?.name !== filename || !Number.isSafeInteger(artifact.bytes) || artifact.bytes <= 0 ||
            artifact.bytes > 5 * 1024 ** 3 || !/^[0-9a-f]{64}$/.test(artifact.sha256)) throw Error('Invalid render artifact.')
        if (filename.endsWith('.png')) {
          const bytes = await bounded(response, 32 * 1024 ** 2)
          await save(jobId, filename, [bytes], artifact, verify)
          return { status, bytes: new Uint8Array(bytes) }
        }
        await save(jobId, filename, response.body, artifact, verify)
        return { status, saved: true }
      }
      const bytes = await bounded(response, frame ? 32 * 1024 ** 2 : 1024 ** 2)
      verify()
      if (frame && saveFrame) {
        if (bytes.readUInt32BE(0) !== 0x89504e47) throw Error('Invalid render frame.')
        await save(jobId, 'frame_' + frame.padStart(6,'0') + '.png', [bytes],
          { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }, verify)
      }
      return { status, bytes: new Uint8Array(bytes) }
    } finally { if (!retained) { streams.delete(id); abort() } }
  }
  return {
    reset,
    commands: {
      renderRequest,
      async renderRead(id) {
        const item = streams.get(id)
        if (!item?.reader) throw Error('Render stream closed.')
        item.verify()
        const chunk = await item.reader.read()
        item.verify()
        if (chunk.done) streams.delete(id)
        return chunk.value
      },
      renderAbort(id) { streams.get(id)?.abort(); streams.delete(id) },
      async renderReveal(owner, id) {
        const epoch = account.epoch()
        const dir = await folders.get(id)
        check(owner, epoch)
        if (dir) await reveal(dir)
      },
    },
  }
}
module.exports = { renderBridge }
