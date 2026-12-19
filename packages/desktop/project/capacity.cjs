const { statfs } = require('node:fs/promises')
const { MAX_OUTPUT_BYTES } = require('../render/passes.cjs')
const { level } = require('./pressure.cjs')
const GiB = 1024 ** 3

/** Convert unprivileged free blocks to a conservative admission estimate.
 * Preserve 5% of the volume (512 MiB to 16 GiB) and subtract queued work.
 * The returned ceilings overlap and cannot be added. */
function capacity(stat, folder, pendingBytes = 0) {
  const { bavail, bsize, blocks } = stat
  if (![bavail, bsize, blocks, pendingBytes].every(n => Number.isSafeInteger(n) && n >= 0)
      || !bsize || !blocks || bavail > blocks) throw Error('Could not measure storage capacity.')
  const reserve = Math.min(16 * GiB, Math.max(GiB / 2, Math.ceil(blocks * bsize / 20)))
  const available = Math.max(0, bavail * bsize - reserve - pendingBytes)
  return {
    maxOutputBytes: Math.min(folder ? 128 * GiB : MAX_OUTPUT_BYTES, Math.floor(available * (folder ? 0.8 : 1))),
    maxSourceBytes: Math.min(folder ? 32 * GiB : 2 * GiB, available),
    pressure: level()
  }
}

/** Only main resolves the storage volume. Paths and disk sizes stay private. */
async function measure(root, folder, pendingBytes) {
  return capacity(await statfs(root), folder, pendingBytes)
}

/** Recheck actual disk availability before staging content or a frame.
 * Concurrent external writes can still exhaust disk during a write. */
async function requireSpace(root, bytes) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > (await measure(root, true)).maxSourceBytes)
    throw Error('Insufficient disk space. Free space on the project volume and retry.')
}
module.exports = { capacity, measure, requireSpace }
