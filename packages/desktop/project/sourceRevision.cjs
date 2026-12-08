const { spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const { constants } = require('node:fs')
const { open } = require('node:fs/promises')
const { join } = require('node:path')
const { projectPath, readBounded, SCENE, SCENE_LIMIT } = require('./files.cjs')

/** Fingerprint the exact source bytes, independently of timestamps and paths. */
function sourceRevision(source) { return createHash('sha256').update(source).digest('hex') }

/** Read the authorized project entry within the folder source byte limit. */
function projectSourceBytes(root) { return readBounded(projectPath(root, SCENE), SCENE_LIMIT) }

/** Read the source and its revision from the same bounded byte snapshot. */
async function readProjectSource(root) {
  const bytes = await projectSourceBytes(root)
  return { scene: bytes.toString('utf8'), diskRevision: sourceRevision(bytes) }
}

/** Verify a disk revision without constructing a second JSON string. */
async function readProjectRevision(root) { return sourceRevision(await projectSourceBytes(root)) }

/** Obtain an exclusive OS lock on the broker-owned descriptor. The lock is
 * attached to the shared file description and outlives the acquiring child;
 * the broker closes its descriptor when work settles or its process exits. */
function acquireLock(fd) {
  const darwin = process.platform === 'darwin'
  if (!darwin && process.platform !== 'linux') throw new Error('Project revision locking is unavailable on this platform.')
  const command = darwin ? '/usr/bin/lockf' : '/usr/bin/flock'
  const args = darwin ? ['-s', '-t', '5', '3'] : ['-w', '5', '-E', '75', '3']
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'ignore', fd] })
    child.once('error', reject)
    child.once('exit', code => {
      if (code === 0 || code === 75) resolve(code === 0)
      else reject(new Error('Could not lock the project source.'))
    })
  })
}

/** Serialize compare-and-publish for cooperating brokers in the same folder.
 * The persistent hidden lock file is never the source and must keep its inode
 * across saves. A timed-out writer leaves project data untouched. */
async function withProjectRevisionLock(root, work) {
  const path = join(projectPath(root, 'content'), '.chorono-save.lock')
  const lock = await open(path, constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600)
  try {
    if (!(await lock.stat()).isFile()) throw new Error('Invalid project revision lock.')
    if (!await acquireLock(lock.fd)) return { ok: false, code: 'PROJECT_BUSY' }
    return await work()
  } finally { await lock.close() }
}

module.exports = { readProjectRevision, readProjectSource, sourceRevision, withProjectRevisionLock }
