const { lstat, unlink } = require('node:fs/promises')
const { join } = require('node:path')
const { randomUUID } = require('node:crypto')
const { ensureProjectDirectory, projectPath, readBounded, writeAtomic } = require('./files.cjs')

const DIRECTORY = 'versions/automatic'
const INDEX = DIRECTORY + '/index.json'
const INDEX_KIND = 'chorono-automatic-backups'
const INDEX_LIMIT = 128 * 1024
const AUTOMATIC_NAME = /^auto-(\d{4}-\d\d-\d\dT)(\d\d)-(\d\d)-(\d\d)-(\d{3})Z-[a-f0-9]{8}\.chorono\.json$/
const DEFAULT_PREFERENCES = Object.freeze({ enabled: false, intervalMinutes: 15, retainedCopies: 10 })

/** A snapshot path is a single generated filename inside the managed directory. */
function isAutomaticBackupPath(relative) {
  return typeof relative === 'string' && relative.startsWith(DIRECTORY + '/') && AUTOMATIC_NAME.test(relative.slice(DIRECTORY.length + 1))
}

/** Validate versioned profile data and reject invalid settings before persisting. */
function validatePreferences(value) {
  if (typeof value?.enabled !== 'boolean' || !Number.isInteger(value.intervalMinutes) ||
    value.intervalMinutes < 1 || value.intervalMinutes > 60 || !Number.isInteger(value.retainedCopies) ||
    value.retainedCopies < 1 || value.retainedCopies > 20) throw new RangeError('Invalid automatic backup preferences.')
  const { enabled, intervalMinutes, retainedCopies } = value
  return { enabled, intervalMinutes, retainedCopies }
}

/** Profile preferences and folder-local portable snapshot files. Callers serialize
 * mutations with ProjectStore and validate project identity and scene data first. */
class AutomaticBackups {
  #file

  constructor(profile) { this.#file = join(profile, 'project-automatic-backups.json') }

  /** Read the current data schema, defaulting when the profile has no valid record. */
  async preferences() {
    try {
      const value = JSON.parse((await readBounded(this.#file, 4096)).toString('utf8'))
      return value?.version === 1 ? validatePreferences(value) : DEFAULT_PREFERENCES
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError || error instanceof RangeError) return DEFAULT_PREFERENCES
      throw error
    }
  }

  /** Atomically merge only fields this profile version understands. The
   * project queue serializes patches so rapid edits to separate fields compose. */
  async setPreferences(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !Object.hasOwn(DEFAULT_PREFERENCES, key))) throw new Error('Invalid automatic backup preferences.')
    const value = validatePreferences({ ...await this.preferences(), ...input })
    await writeAtomic(this.#file, JSON.stringify({ version: 1, ...value }))
    return value
  }

  /** Read only the app's versioned catalogue. A missing catalogue is valid for
   * an old project. An unrecognized file blocks publication and is preserved. */
  async #readIndex(root) {
    try {
      await lstat(projectPath(root, 'versions', true))
      await lstat(projectPath(root, DIRECTORY, true))
      const data = JSON.parse((await readBounded(projectPath(root, INDEX, true), INDEX_LIMIT)).toString('utf8'))
      if (data?.kind !== INDEX_KIND || data.version !== 1 || !Array.isArray(data.names) ||
        data.names.some(name => typeof name !== 'string' || !AUTOMATIC_NAME.test(name)) ||
        new Set(data.names).size !== data.names.length) throw new Error('Invalid automatic backup index.')
      return data.names
    } catch (error) {
      if (error.code === 'ENOENT') return null
      if (error instanceof SyntaxError) throw new Error('Invalid automatic backup index.')
      throw error
    }
  }

  /** Replace the complete catalogue. Its order is actual creation order, even
   * when the system clock jumps while the project is open. */
  async #writeIndex(root, names, exclusive = false) {
    const text = JSON.stringify({ kind: INDEX_KIND, version: 1, names })
    if (Buffer.byteLength(text) > INDEX_LIMIT) throw new Error('Automatic backup index exceeds its size limit.')
    await writeAtomic(projectPath(root, INDEX, true), text, { exclusive })
  }

  /** Check a catalogue entry before exposing or removing it. Missing and
   * non-regular files are left alone. */
  async #regularPath(root, name) {
    try {
      const filename = join(projectPath(root, DIRECTORY), name)
      return (await lstat(filename)).isFile() ? filename : undefined
    } catch (error) { if (error.code === 'ENOENT') return undefined; throw error }
  }

  /** Enumerate catalogue-owned regular snapshots, newest first. */
  async list(root) {
    const names = await this.#readIndex(root) ?? []
    const files = []
    for (const name of names.reverse()) {
      if (await this.#regularPath(root, name)) files.push({ name, path: DIRECTORY + '/' + name,
        savedAt: name.replace(AUTOMATIC_NAME, '$1$2:$3:$4.$5Z') })
    }
    return files
  }

  /** Automatic snapshots must be represented in the project's own catalogue. */
  async owns(root, relative) {
    return isAutomaticBackupPath(relative) && (await this.#readIndex(root) ?? []).includes(relative.slice(DIRECTORY.length + 1))
  }

  /** Publish a fully prepared project archive, then enforce retention. The new
   * archive survives even after a clock change or a failed cleanup. Existing
   * user files, manual versions, directories and symlinks are never removed. */
  async write(root, text, count) {
    await ensureProjectDirectory(root, 'versions')
    await ensureProjectDirectory(root, DIRECTORY)
    const index = await this.#readIndex(root)
    const savedAt = new Date().toISOString()
    const name = 'auto-' + savedAt.replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8) + '.chorono.json'
    const path = projectPath(root, DIRECTORY + '/' + name, true)
    await writeAtomic(path, text, { exclusive: true })
    const names = [...(index ?? []), name]
    try {
      await this.#writeIndex(root, names, index === null)
    } catch (error) {
      await unlink(path).catch(() => undefined)
      throw error
    }
    try {
      const present = []
      for (const entry of names) {
        if (await this.#regularPath(root, entry)) present.push(entry)
      }
      const excess = Math.max(0, present.length - count)
      for (const previous of present.slice(0, excess)) {
        const file = await this.#regularPath(root, previous)
        if (file) await unlink(file)
      }
      const remaining = present.slice(excess)
      if (remaining.length !== names.length) await this.#writeIndex(root, remaining)
      return { savedAt }
    } catch (error) {
      return { savedAt, warning: 'Backup saved. Could not finish rotating previous copies. ' + error.message }
    }
  }
}

module.exports = { AutomaticBackups }
