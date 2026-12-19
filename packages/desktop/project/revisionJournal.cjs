const io = require('node:fs/promises')
const { join } = require('node:path')
const { parseScene, readBounded, SCENE_LIMIT, writeAtomic } = require('./files.cjs')
const { readProjectSource, sourceRevision, withProjectRevisionLock } = require('./sourceRevision.cjs')
const { mirrorProjectScenes, prepareProjectSceneMirrors } = require('./scenes.cjs')

const intent = '.chorono-pending-save.json'
const previous = '.chorono-previous-source.json'

/** The portable source is the commit point. Keep one verified predecessor
 * outside the editable asset tree. The intent names no paths and never
 * supplies bytes to the renderer. A failed stage cannot replace the source. */
async function beginProjectSave(root, id, revision, next) {
  const before = await readProjectSource(root)
  if (before.diskRevision !== revision) return false
  parseScene(before.scene)
  const strict = { onSyncError: error => { throw error } }
  const backup = join(root, previous)
  if (revision !== next) {
    await writeAtomic(backup, before.scene, strict)
    if (sourceRevision(await readBounded(backup, SCENE_LIMIT)) !== revision) throw new Error('Project backup verification failed.')
  }
  await writeAtomic(join(root, intent), JSON.stringify({ version: 1, id, revision, next }), strict)
  return true
}

/** Recreate legacy scene checksums once, lazily. Journal metadata alone
 * cannot authorize overwriting a modified local scene. The old source must
 * also match the expected project revision byte for byte. */
function compareLegacyViews(root, revision) {
  let hashes
  return { async previous() {
    if (hashes) return hashes
    const data = await readBounded(join(root, previous), SCENE_LIMIT)
    if (sourceRevision(data) !== revision) throw new Error('Cannot verify the previous project source.')
    const next = new Map()
    await mirrorProjectScenes(root, prepareProjectSceneMirrors(parseScene(data.toString('utf8'))), undefined, revision, { hashes: next })
    hashes = next
    return hashes
  } }
}

/** Called only under the project revision lock, after every required view
 * was refreshed. A late crash retaining the marker is safe to replay. */
async function endProjectSave(root) {
  await io.unlink(join(root, intent))
}

/** A failed derivative never replaces a user's editable source. On next
 * open, rebuild from the matching primary only. Read-only media or an
 * unrecognized revision leaves the marker and the source available. */
async function repairProjectViews(root, id) {
  const filename = join(root, intent)
  try { await io.lstat(filename) } catch (error) { if (error.code === 'ENOENT') return true; return false }
  try {
    return await withProjectRevisionLock(root, async () => {
      const marker = JSON.parse((await readBounded(filename, 2048)).toString('utf8'))
      const { scene, diskRevision } = await readProjectSource(root)
      if (marker.version !== 1 || marker.id !== id || ![marker.revision, marker.next].includes(diskRevision)) return false
      if (diskRevision === marker.next) {
        await mirrorProjectScenes(root, prepareProjectSceneMirrors(parseScene(scene)), undefined, diskRevision, compareLegacyViews(root, marker.revision))
      }
      await endProjectSave(root)
      return true
    }) === true
  } catch { return false }
}

module.exports = { compareLegacyViews, beginProjectSave, endProjectSave, repairProjectViews, pendingProjectSave: intent }
