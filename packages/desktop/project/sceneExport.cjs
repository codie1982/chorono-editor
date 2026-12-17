const { lstat } = require('node:fs/promises')
const { basename, dirname } = require('node:path')
const { parseScene, readBounded, SCENE_LIMIT, writeAtomic } = require('./files.cjs')
const { sourceRevision } = require('./sourceRevision.cjs')

/** Commit only a native picker result. Refuse reserved project records and
 * links. A new destination is created exclusively. An approved overwrite
 * keeps the previously read bytes in a sibling backup and rechecks the file. */
async function saveSceneCopy(filename, text) {
  parseScene(text)
  const name = basename(filename).toLowerCase()
  if (!name.endsWith('.json') || name.startsWith('.chorono-') || ['project.chorono.json', 'scene.chorono.json', 'index.chorono.json'].includes(name)
      || (name === 'main.chorono.json' && basename(dirname(filename)).toLowerCase() === 'content')) {
    throw new Error('Choose a separate JSON file outside the project’s managed documents.')
  }
  const info = await lstat(filename).catch(error => { if (error.code !== 'ENOENT') throw error })
  if (info && !info.isFile()) throw new Error('Choose a regular JSON file.')
  const previous = info && await readBounded(filename, SCENE_LIMIT)
  let durable = true
  const onSyncError = () => { durable = false }
  if (previous) {
    const backup = filename + '.bak'
    const existing = await lstat(backup).catch(error => { if (error.code !== 'ENOENT') throw error })
    if (existing && (!existing.isFile() || !existing.size)) throw new Error('The scene backup path is occupied.')
    if (existing) parseScene((await readBounded(backup, SCENE_LIMIT)).toString('utf8'))
    parseScene(previous.toString('utf8'))
    await writeAtomic(backup, previous, { exclusive: !existing, onSyncError })
    if (!durable) throw new Error('The previous scene backup could not be confirmed.')
  }
  const published = await writeAtomic(filename, text, {
    exclusive: !previous, onSyncError,
    canPublish: previous ? async () => (await readBounded(filename, SCENE_LIMIT)).equals(previous) : undefined,
  })
  if (!published) throw new Error('Scene changed on disk. Save as a new file.')
  if (!durable && sourceRevision(await readBounded(filename, SCENE_LIMIT)) !== sourceRevision(text)) {
    throw new Error('Could not verify the saved scene. Check the file before retrying.')
  }
  return { durable }
}

module.exports = { saveSceneCopy }
