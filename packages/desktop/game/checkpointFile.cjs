const { createHash, randomUUID } = require('node:crypto')
const { constants } = require('node:fs')
const io = require('node:fs/promises')
const { dirname, join } = require('node:path')

const MAX_PAYLOAD_BYTES = 256 * 1024
const MAX_FILE_BYTES = 4 * MAX_PAYLOAD_BYTES + 4096
const READ_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK

/** Accept only scoped token identifiers. A hash of the key is the disk name. */
function checkpointKeyParts(key) {
  if (typeof key !== 'string' || key.length > 176 || !/^(preview|player):[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{1,80}:(main|slot-2|slot-3)$/.test(key)) {
    throw new Error('Invalid Game checkpoint key.')
  }
  return key.split(':')
}

/** Slot metadata remains readable independently of the current payload. */
function hasSlotHeader(slot) {
  return !!slot && Number.isSafeInteger(slot.committedGeneration) && slot.committedGeneration >= 0
    && Number.isSafeInteger(slot.issuedGeneration) && slot.issuedGeneration >= slot.committedGeneration
}

/** Validate size and hash before retaining or publishing one verified record. */
function isVerifiedRecord(record, key, generation) {
  return !!record && record.version === 1 && record.generation === generation && Number.isSafeInteger(generation) && generation > 0
    && typeof record.payload === 'string' && record.payload.length <= MAX_PAYLOAD_BYTES
    && record.bytes === Buffer.byteLength(record.payload) && record.bytes > 0 && record.bytes <= MAX_PAYLOAD_BYTES
    && typeof record.checksum === 'string' && /^[a-f0-9]{64}$/.test(record.checksum)
    && createHash('sha256').update(JSON.stringify([key, generation, record.payload])).digest('hex') === record.checksum
}

/** Keep only the verified wire fields on newly committed records. */
function recordFields({ version, generation, bytes, checksum, payload }) {
  return { version, generation, bytes, checksum, payload }
}

/** Read a bounded regular file through one descriptor without following a
 * symlink. Malformed contents still provide a revision for backup recovery. */
async function readCheckpointFile(filename) {
  let file
  try { file = await io.open(filename, READ_FLAGS) }
  catch (error) { if (error.code === 'ENOENT') return { revision: null }; throw error }
  try {
    const stat = await file.stat({ bigint: true })
    if (!stat.isFile()) throw new Error('The checkpoint is not a regular file.')
    if (stat.size > MAX_FILE_BYTES) return { revision: `${stat.ino}/${stat.size}/${stat.mtimeNs}`, record: null }
    const bytes = Buffer.alloc(Number(stat.size) + 1)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset !== Number(stat.size)) throw new Error('The checkpoint changed while reading.')
    const content = bytes.subarray(0, offset)
    const revision = createHash('sha256').update(content).digest('hex')
    try { return { revision, record: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(content)) } }
    catch { return { revision, record: null } }
  } finally { await file.close() }
}

/** Stage, flush and read back exact bytes before replacing the destination.
 * The rename is the publish point. A crash before it leaves the old file. */
async function replaceCheckpointFile(filename, record) {
  const directory = dirname(filename)
  const temp = join(directory, `.checkpoint-${randomUUID()}.tmp`)
  const bytes = Buffer.from(JSON.stringify(record))
  if (bytes.length > MAX_FILE_BYTES) throw new Error('The Game checkpoint exceeds its file budget.')
  try {
    const file = await io.open(temp, 'wx+', 0o600)
    try {
      await file.writeFile(bytes)
      await file.sync()
      const staged = Buffer.alloc(bytes.length + 1)
      const { bytesRead } = await file.read(staged, 0, staged.length, 0)
      if (bytesRead !== bytes.length || !bytes.equals(staged.subarray(0, bytesRead))) throw new Error('The staged checkpoint could not be verified.')
    } finally { await file.close() }
    await io.rename(temp, filename)
    const folder = await io.open(directory, READ_FLAGS)
    try { await folder.sync() } finally { await folder.close() }
  } finally { await io.rm(temp, { force: true }) }
}

/** Keep a verified previous payload outside the head file. A bad JSON head
 * can then use the same explicit recovery path as a damaged payload checksum. */
async function readSlot(headPath, backupPath, key) {
  const [head, mirror] = await Promise.all([readCheckpointFile(headPath), readCheckpointFile(backupPath)])
  const revision = head.revision === null && mirror.revision === null ? null
    : createHash('sha256').update(JSON.stringify([head.revision, mirror.revision])).digest('hex')
  const backup = hasSlotHeader(mirror.record) && mirror.record.backup?.generation < mirror.record.committedGeneration
    && isVerifiedRecord(mirror.record.backup, key, mirror.record.backup.generation) ? mirror.record : undefined
  if (hasSlotHeader(head.record)) {
    const record = head.record
    if (backup?.committedGeneration === record.committedGeneration
      && !isVerifiedRecord(record.backup, key, record.backup?.generation)) record.backup = backup.backup
    record.issuedGeneration = Math.max(record.issuedGeneration, backup?.issuedGeneration ?? 0)
    return { revision, record }
  }
  return { revision, record: backup ?? (revision === null ? undefined : null), fromMirror: !!backup }
}

/** Admit only a one-step reservation or publication of a reserved generation.
 * Import is the only path that can initialize a file from an older generation. */
function nextSlot(record, previous, key) {
  if (!hasSlotHeader(record)) throw new Error('Invalid Game checkpoint record.')
  const { committedGeneration, issuedGeneration, current, backup } = record
  const old = previous ?? { committedGeneration: 0, issuedGeneration: 0 }
  if (committedGeneration === old.committedGeneration && issuedGeneration === old.issuedGeneration + 1) {
    return { ...old, issuedGeneration }
  }
  if (committedGeneration <= old.committedGeneration || previous && issuedGeneration !== old.issuedGeneration
    || current && !isVerifiedRecord(current, key, committedGeneration)
    || backup && (backup.generation >= committedGeneration || !isVerifiedRecord(backup, key, backup.generation))
    || !current && (!backup || previous)) throw new Error('Invalid checkpoint generation or checksum.')
  return { committedGeneration, issuedGeneration, ...(current && { current: recordFields(current) }), ...(backup && { backup: recordFields(backup) }) }
}

/** Own a private profile's slot files. Its single Electron process serializes
 * publications and exact-byte CAS prevents stale renderer transactions. The
 * mirror is written first from the previous verified payload. Until the head
 * publishes, a readable old head remains authoritative. */
class GameCheckpointFiles {
  #directory
  #tail = Promise.resolve()

  constructor(profile) {
    this.#directory = join(profile, 'Game Checkpoints')
  }

  /** Serialize metadata and byte observations with publication. */
  #run(key, action) {
    checkpointKeyParts(key)
    const id = createHash('sha256').update(key).digest('hex')
    const file = join(this.#directory, `${id}.json`)
    const mirror = join(this.#directory, `${id}.previous.json`)
    const result = this.#tail.then(async () => {
      await io.mkdir(this.#directory, { recursive: true, mode: 0o700 })
      if (!(await io.lstat(this.#directory)).isDirectory()) throw new Error('Invalid Game checkpoint directory.')
      return action(await readSlot(file, mirror, key), file, mirror)
    })
    this.#tail = result.catch(() => {})
    return result
  }

  /** Return one detached slot and an exact revision for the next write. */
  read(key) { return this.#run(key, ({ revision, record }) => ({ revision, record })) }

  /** Replace complete validated bytes only if no other renderer or file write
   * changed the observed slot. Reservation writes preserve the old envelopes. */
  compareAndSwap(key, expectedRevision, record) {
    return this.#run(key, async (slot, file, mirror) => {
      if (slot.revision !== expectedRevision) return false
      if (slot.revision !== null && !hasSlotHeader(slot.record)) throw new Error('The Game checkpoint is damaged.')
      const next = nextSlot(record, slot.record, key)
      if (slot.fromMirror && next.committedGeneration === slot.record.committedGeneration) {
        // Reserve in the mirror so an interrupted recovery leaves the damaged head in place.
        await replaceCheckpointFile(mirror, next)
        return true
      }
      if (next.backup && next.committedGeneration !== slot.record?.committedGeneration) {
        const { issuedGeneration, committedGeneration, backup } = next
        await replaceCheckpointFile(mirror, { issuedGeneration, committedGeneration, backup })
      }
      await replaceCheckpointFile(file, next)
      return true
    })
  }
}

module.exports = { GameCheckpointFiles, checkpointKeyParts }
