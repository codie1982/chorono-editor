const fs = require('node:fs')
const io = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { MANIFEST, SCENE, FOLDERS, SCENE_LIMIT, projectPath, readBounded, writeAtomic, parseScene, safeName, listTree, ensureProjectDirectory } = require('./files.cjs')

const { prepareProjectSceneMirrors, mirrorProjectScenes, identifySceneFolders, isSceneAssetPath, describeProjectViewports, readProjectPreview } = require('./scenes.cjs')
const { ensureModeFolders, attachModeAssets, describeAssetLocations, changeAssetFolder, importAssetFiles } = require('./assetFolders.cjs')
const { generateProjectName } = require('./projectNames.cjs')
const { RenderEnvironments } = require('./renderEnvironments.cjs')
const { projectRenderOutputs } = require('../render/projectOutputs.cjs')
const { compareLegacyViews, beginProjectSave, endProjectSave, repairProjectViews, pendingProjectSave } = require('./revisionJournal.cjs')
const { AutomaticBackups } = require('./automaticBackups.cjs')
const { readProjectRevision, readProjectSource, sourceRevision, withProjectRevisionLock } = require('./sourceRevision.cjs')
const { ensureGameFolders, hasGameSource, gameAssetLocation } = require('./gameFolders.cjs')

const VERSION_NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9]{8}\.chorono\.json$/
const RECENT_LIMIT = 40

/** A folder project owns a portable workspace, saved scene files and a versioned manifest.
 * The profile stores recent paths only. Commands never accept arbitrary
 * absolute paths from the renderer, and mutations run in order. */
class ProjectStore {
  #active
  #verifiedFrames = new (require('./sequenceMedia.cjs').VerifiedFrames)()
  #mediaCopy = new (require('./mediaCopy.cjs').MediaCopy)()

  /** Media calls run on the same serialized IPC queue as project publication. */
  beginMediaCopy() { return this.#mediaCopy.begin(this.#active) }

  /** Drop abandoned media if the initiating window disappears. */
  disposeMediaCopy() { return this.#mediaCopy.dispose() }

  /** Release temporary bytes after cancellation, failure or success. */
  endMediaCopy(key) { return this.#mediaCopy.end(key) }

  /** Keep decoded media in the broker. Limit each IPC request to 256 hashes
   * or a single new item. No unvalidated path crosses the renderer boundary. */
  async prepareMedia(key, copy, kind, hashes, bytes) {
    if (!Array.isArray(hashes) || !hashes.length || hashes.length > 256 ||
        (bytes !== undefined && hashes.length !== 1)) throw Error('Invalid project media batch.')
    for (const digest of hashes) {
      const adapter = require('./mediaCopy.cjs').mediaAdapter(kind, digest)
      if (copy !== undefined) await this.#mediaCopy.stage(copy, this.#active, kind, digest, bytes)
      else if (kind === 'frame' && bytes === undefined) await this.#verifiedFrames.check(this.#root(key),digest)
      else if (bytes === undefined) await adapter.read(this.#root(key), digest)
      else await adapter.write(this.#root(key), digest, bytes)
    }
  }
  #authorized = new Map()
  #pending = Promise.resolve()
  #destination
  #recentFile
  #defaultFolderFile
  defaultFolder

  constructor(profile, documents) {
    this.#recentFile = path.join(profile, 'recent-projects.json')
    this.#defaultFolderFile = path.join(profile, 'default-project-folder.json')
    this.defaultFolder = path.join(documents, 'Chorono Projects')
    this.renderEnvironments = new RenderEnvironments(profile)
    this.backups = new AutomaticBackups(profile)
  }

  /** Serialize user commands so index updates and version writes cannot race. */
  run(job) {
    const next = this.#pending.then(job)
    this.#pending = next.catch(() => undefined)
    return next
  }

  async #recent() {
    try {
      const list = JSON.parse((await readBounded(this.#recentFile, 256 * 1024)).toString('utf8'))
      return Array.isArray(list) ? list.filter(item => typeof item?.key === 'string' && typeof item.folder === 'string').slice(0, RECENT_LIMIT) : []
    } catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return []; throw error }
  }

  /** Returns project cards in last-opened order, with stale locations marked. */
  async cards() {
    return Promise.all((await this.#recent()).map(async item => {
      try {
        const manifest = await this.#manifest(item.folder)
        return { ...item, ...manifest, available: true }
      } catch { return { ...item, available: false } }
    }))
  }

  /** Read the profile's picker-authorized default without changing the open project. */
  async configuredDefaultFolder() {
    try {
      const folder = JSON.parse((await readBounded(this.#defaultFolderFile, 8192)).toString('utf8'))
      if (typeof folder === 'string' && path.isAbsolute(folder)) return folder
    } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error }
    return this.defaultFolder
  }

  /** Save a canonical directory from the native picker. Null restores the app default. */
  async setDefaultFolder(folder) {
    const canonical = folder === null ? null : await io.realpath(folder)
    if (canonical && !(await io.stat(canonical)).isDirectory()) throw new Error('Choose a project folder.')
    await writeAtomic(this.#defaultFolderFile, JSON.stringify(canonical))
  }

  /** Picked folders are authorized by Electron dialogs, never renderer input. */
  async chooseDestination(folder) {
    this.#destination = await io.realpath(folder)
    return this.#destination
  }

  async #manifest(root) {
    const manifest = JSON.parse((await readBounded(projectPath(root, MANIFEST), 16384)).toString('utf8'))
    if (manifest.version !== 1 || typeof manifest.name !== 'string' || !manifest.name.trim() || manifest.name.length > 120 ||
        !/^[a-f0-9-]{36}$/i.test(manifest.id) || typeof manifest.createdAt !== 'string' || manifest.entry !== SCENE) {
      throw new Error('Choose a folder containing a supported Chorono project.')
    }
    return { id: manifest.id, name: manifest.name, createdAt: manifest.createdAt }
  }

  async #remember(root, manifest) {
    const key = createHash('sha256').update(root).digest('hex')
    const record = { ...manifest, key, folder: root, openedAt: new Date().toISOString(), available: true }
    this.#authorized.set(key, record)
    const recent = [record, ...(await this.#recent()).filter(item => item.key !== key)].slice(0, RECENT_LIMIT)
    await writeAtomic(this.#recentFile, JSON.stringify(recent, null, 2))
    return record
  }

  /** Create only into a new directory. Even a repeated name never rewrites
   * another project. The manifest is published after its scene is complete. */
  async create(input) {
    if (typeof input?.name !== 'string' || input.name.length > 80 || typeof input.custom !== 'boolean') throw new Error('Invalid project settings.')
    const scene = parseScene(input.scene)
    const entered = input.name.trim()
    const name = safeName(entered || generateProjectName())
    if (input.custom && !this.#destination) throw new Error('Choose a destination folder.')
    const parent = input.custom ? this.#destination : await this.configuredDefaultFolder()
    if (!input.custom) await io.mkdir(parent, { recursive: true })
    const canonical = await io.realpath(parent)
    if (input.custom && canonical !== parent) throw new Error('Choose the destination again because it has moved.')
    await io.access(canonical, fs.constants.W_OK | fs.constants.X_OK)
    const free = await io.statfs(canonical, { bigint: true })
    if (free.bavail * free.bsize < BigInt(Buffer.byteLength(input.scene))) throw new Error('Not enough space for this project.')
    let root
    let number = 1
    for (; number <= 1000; number++) {
      const candidate = path.join(canonical, number === 1 ? name : name + ' ' + number)
      try { await io.mkdir(candidate); root = candidate; break }
      catch (error) { if (error.code !== 'EEXIST') throw error }
    }
    if (!root) throw new Error('Choose a different project name or location.')
    const manifest = { id: randomUUID(), name: entered || (number === 1 ? name : name + ' ' + number), createdAt: new Date().toISOString() }
    // Only the exclusively created directory is eligible for rollback.
    const identity = await io.lstat(root)
    try {
      for (const folder of FOLDERS) await io.mkdir(projectPath(root, folder, true))
      await ensureModeFolders(root)
      if (input.copyKey !== undefined) await this.#mediaCopy.publish(input.copyKey, this.#active, root)
      if (hasGameSource(scene)) await ensureGameFolders(root)
      if (!entered && input.preserveComposition !== true) scene.composition.id = manifest.name
      if ([1, 2, 3].includes(scene.editorSession?.version)) scene.editorSession.sessionId = manifest.id
      const serialized = JSON.stringify(scene, null, 2)
      await mirrorProjectScenes(root, prepareProjectSceneMirrors(scene), input.previews, sourceRevision(serialized))
      const missing = await this.renderEnvironments.mirror(root, scene, [],
        input.copyKey !== undefined ? this.#active?.folder : undefined)
      if (input.copyKey !== undefined && missing.length) throw Error('Project copy is missing a referenced HDR environment.')
      await writeAtomic(projectPath(root, SCENE, true), serialized)
      await writeAtomic(projectPath(root, MANIFEST, true), JSON.stringify({ ...manifest, version: 1, entry: SCENE }, null, 2))
      return { project: await this.#remember(root, manifest), scene: serialized, diskRevision: sourceRevision(serialized) }
    } catch (error) {
      const current = await io.lstat(root).catch(() => null)
      if (current?.isDirectory() && current.dev === identity.dev && current.ino === identity.ino &&
          !fs.existsSync(path.join(root, MANIFEST))) await io.rm(root, { recursive: true, force: true })
      throw error
    }
  }

  /** Open archives only through the picker or the known recent-project index. */
  async openFolder(folder) {
    const root = await io.realpath(folder)
    const manifest = await this.#manifest(root)
    const ready = await repairProjectViews(root, manifest.id)
    const source = await readProjectSource(root)
    if (!ready) source.mirrorsSaved = false
    // Older projects can still be opened from a read-only volume.
    await ensureProjectDirectory(root, 'assets/raw').catch(() => undefined)
    return { project: await this.#remember(root, manifest), ...source }
  }

  async openRecent(key) {
    const item = (await this.#recent()).find(record => record.key === key)
    if (!item) throw new Error('This project is no longer in Recent Projects.')
    return this.openFolder(item.folder)
  }

  /** Read one broker-verified source without activating, repairing or touching
   * recents. Reject stale identities even if a new folder has the same name. */
  async compareSource(key) {
    const { folder, id } = await this.#managed(key)
    if (await io.realpath(folder) !== folder || createHash('sha256').update(folder).digest('hex') !== key)
      throw new Error('The project folder moved. Open it again.')
    const { scene, diskRevision } = await readProjectSource(folder)
    const data = parseScene(scene)
    return { id, diskRevision, title: data.composition.id,
      layers: data.layers.length, assets: data.assets.length, timelines: data.timelines.length }
  }

  /** Read a recent project’s saved scene entries without opening its workspace
   * or changing its last-opened position. */
  async inspectRecent(key) {
    const { folder } = await this.#managed(key)
    const text = (await readBounded(projectPath(folder, SCENE), SCENE_LIMIT)).toString('utf8')
    return describeProjectViewports(folder, parseScene(text))
  }

  /** Limit recent-project image reads to generated, bounded scene thumbnails. */
  async readRecentPreview(key, relative) {
    const { folder } = await this.#managed(key)
    return readProjectPreview(folder, relative)
  }

  /** Unlist a project without moving its folder or retiring the active editor. */
  async removeRecent(key) {
    const recent = await this.#recent()
    const next = recent.filter(item => item.key !== key)
    if (next.length === recent.length) return
    await writeAtomic(this.#recentFile, JSON.stringify(next, null, 2))
    if (this.#active?.key !== key) this.#authorized.delete(key)
  }

  /** Open management only for the same canonical folder and project recorded
   * by the picker. A replaced folder or unrelated project is rejected. */
  async #managed(key) {
    const record = this.#active?.key === key ? this.#active : (await this.#recent()).find(item => item.key === key)
    if (!record) throw new Error('This project is no longer in Recent Projects.')
    const manifest = await this.#manifest(record.folder)
    if (manifest.id !== record.id || (await io.stat(projectPath(record.folder, SCENE))).size > SCENE_LIMIT)
      throw new Error('Open this project again before managing its folder.')
    return { ...record, ...manifest }
  }

  /** Change the project display name in place so its folder, key and asset
   * paths stay stable. Scene titles are edited independently. */
  async rename(key, value) {
    const name = typeof value === 'string' ? value.trim() : ''
    if (!name || name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(name)) throw new Error('Enter a valid project name of up to 80 characters.')
    const { folder, id, createdAt } = await this.#managed(key)
    await writeAtomic(projectPath(folder, MANIFEST), JSON.stringify({ id, name, createdAt, version: 1, entry: SCENE }, null, 2))
    const project = await this.#remember(folder, { id, name, createdAt })
    if (this.#active?.key === key) this.#active = project
    return project
  }

  /** Duplicate the saved folder beside its source under a fresh identity.
   * Linked external files are left external and no existing folder is overwritten. */
  async duplicate(key) {
    const project = await this.#managed(key)
    const name = project.name.slice(0, 70) + ' Copy'
    const scene = parseScene((await readBounded(projectPath(project.folder, SCENE), SCENE_LIMIT)).toString('utf8'))
    const manifest = { id: randomUUID(), name, createdAt: new Date().toISOString() }
    if ([1, 2, 3].includes(scene.editorSession?.version)) scene.editorSession.sessionId = manifest.id
    let root
    const stem = safeName(project.name.slice(0, 60)) + ' Copy'
    for (let count = 1; count <= 1000; count++) {
      const candidate = path.join(path.dirname(project.folder), stem + (count === 1 ? '' : ' ' + count))
      try {
        await io.mkdir(candidate)
        root = candidate
        if (count > 1) manifest.name += ' ' + count
        break
      } catch (error) { if (error.code !== 'EEXIST') throw error }
    }
    if (!root) throw new Error('Too many project copies share this name.')
    try {
      const filter = async source => {
        const relative = path.relative(project.folder, source)
        if (relative === MANIFEST || relative === SCENE || path.basename(relative).startsWith('.')) return false
        const entry = await io.lstat(source)
        return entry.isDirectory() || entry.isFile()
      }
      // Electron's bundled Node rejects copying onto an existing target with
      // errorOnExist. Copy into the reserved root one new entry at a time.
      for (const name of await io.readdir(project.folder)) {
        await io.cp(path.join(project.folder, name), path.join(root, name), { recursive: true, force: false, errorOnExist: true, filter })
      }
      await writeAtomic(projectPath(root, SCENE, true), JSON.stringify(scene, null, 2))
      await writeAtomic(projectPath(root, MANIFEST, true), JSON.stringify({ ...manifest, version: 1, entry: SCENE }, null, 2))
    } catch (error) {
      await io.rm(root, { recursive: true, force: true })
      throw error
    }
    return this.#remember(root, manifest)
  }

  /** Move an authorized project only after native confirmation. Cancellation
   * leaves both the folder and recent list untouched. */
  async trash(key, confirm, move) {
    const project = await this.#managed(key)
    if (!await confirm(project)) return false
    await this.#managed(key)
    await move(project.folder)
    if (this.#active?.key === key) this.#active = undefined
    this.#authorized.delete(key)
    await this.removeRecent(key)
    return true
  }

  /** Resolve a recent project's verified folder for the platform file browser. */
  async revealProject(key) { return (await this.#managed(key)).folder }

  /** Bind native output only after the renderer has adopted a valid scene. */
  activate(key) {
    if(this.#active?.key!==key) this.#verifiedFrames.clear()
    if (key === null) { this.#active = undefined; return }
    const project = this.#authorized.get(key)
    if (!project) throw new Error('Open the project before activating it.')
    this.#active = project
  }

  #root(key) {
    if (this.#active?.key !== key) throw new Error('Open this project before modifying its files.')
    return this.#active.folder
  }

  /** Compare against the exact source observed by the editor, then recheck
   * after staging the authoritative file. Cooperating brokers hold the lock
   * through publication and regeneration of saved scene views. Errors in
   * derived outputs still return the published source revision. */
  async save(key, text, expectedDiskRevision, checkpoint, previews) {
    const root = this.#root(key)
    const projectId = this.#active.id
    if (typeof expectedDiskRevision !== 'string' || !/^[a-f0-9]{64}$/u.test(expectedDiskRevision)) throw new Error('Open the current project source before saving it.')
    const scene = parseScene(text)
    return withProjectRevisionLock(root, async () => {
      const matchesDisk = async () => {
        try { return (await this.#manifest(root)).id === projectId && await readProjectRevision(root) === expectedDiskRevision }
        catch { return false }
      }
      if (!await matchesDisk()) return { ok: false, code: 'REVISION_CONFLICT' }

      const mirrors = prepareProjectSceneMirrors(scene)
      await this.renderEnvironments.mirror(root, scene)
      const next = sourceRevision(text)
      if (!await beginProjectSave(root, projectId, expectedDiskRevision, next)) return { ok: false, code: 'REVISION_CONFLICT' }
      let durable = true
      const published = await writeAtomic(projectPath(root, SCENE, true), text, {
        canPublish: matchesDisk, onSyncError: () => { durable = false },
      })
      if (!published) return { ok: false, code: 'REVISION_CONFLICT' }

      const result = { ok: true, diskRevision: next }
      if (!durable) {
        if (await readProjectRevision(root) !== result.diskRevision) return { ok: false, code: 'REVISION_CONFLICT' }
        result.durable = false
      }
      try {
        if (hasGameSource(scene)) await ensureGameFolders(root)
        await mirrorProjectScenes(root, mirrors, previews, next, compareLegacyViews(root, expectedDiskRevision))
        await endProjectSave(root)
      }
      catch { result.mirrorsSaved = false }
      if (checkpoint) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8) + '.chorono.json'
        try { result.checkpointSaved = await writeAtomic(projectPath(root, 'versions/' + stamp, true), text) }
        catch { result.checkpointSaved = false }
      }
      return result
    })
  }

  /** Write only a portable backup of committed source for the active folder.
   * The broker validates source and policy under the normal project queue. */
  async saveAutomaticBackup(key, text, historyHashes = []) {
    const root = this.#root(key)
    const preferences = await this.backups.preferences()
    if (!preferences.enabled) return null
    const manifest = await this.#manifest(root)
    if (manifest.id !== this.#active.id) throw new Error('Open this project again before backing it up.')
    const scene = parseScene(text)
    if (scene.editorSession?.sessionId !== manifest.id) throw new Error('The backup belongs to a different project.')
    if (!Array.isArray(historyHashes) || historyHashes.length > SCENE_LIMIT / 64 ||
      historyHashes.some(hash => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) throw new Error('Invalid backup render environment references.')
    const missing = await this.renderEnvironments.mirror(root, scene, historyHashes)
    if (missing.length) throw new Error(`Automatic backup failed. ${missing.length} referenced HDR environment file(s) are missing.`)
    return this.backups.write(root, text, preferences.retainedCopies)
  }

  /** New sessions can show the most recent backup already on disk. */
  async latestAutomaticBackup(key) {
    const latest = (await this.backups.list(this.#root(key)))[0]
    return latest ? { savedAt: latest.savedAt } : null
  }

  /** Read a verified manual version or automatic backup for the shared loader. */
  async readVersion(key, relative) {
    const root = this.#root(key)
    const manual = typeof relative === 'string' && relative.startsWith('versions/') && VERSION_NAME.test(relative.slice(9))
    if (!manual && !(await this.backups.owns(root, relative))) throw new Error('Invalid version.')
    return (await readBounded(projectPath(root, relative), SCENE_LIMIT)).toString('utf8')
  }

  async tree(key) {
    const root = this.#root(key)
    const tree = await listTree(root, [MANIFEST, 'content', 'assets', 'game', 'scenes', 'output', 'runtime', 'versions'])
    const outputRoot = tree.find(item => item.path === 'output')
    const render = outputRoot?.children?.find(item => item.path === 'output/render')
    if (render) {
      render.name = 'Render Output'
      render.children = [...await projectRenderOutputs(root), ...(render.children ?? [])]
    }
    const versions = tree.find(item => item.path === 'versions')
    const backups = await this.backups.list(root).catch(() => [])
    if (versions) {
      versions.children = (versions.children ?? []).filter(item => item.path !== 'versions/automatic')
      if (backups.length) versions.children.unshift({ name: 'automatic', path: 'versions/automatic', children: backups })
    } else if (backups.length) {
      tree.push({ name: 'versions', path: 'versions', children: [{ name: 'automatic', path: 'versions/automatic', children: backups }] })
    }
    await attachModeAssets(root, tree.find(item => item.path === 'assets'))
    // Never offer a partial set of managed scenes as current.
    if (fs.existsSync(path.join(root, pendingProjectSave))) {
      const assets = tree.find(item => item.path === 'assets')
      if (assets?.children) assets.children = assets.children.filter(item => item.path !== 'assets/scenes')
      return tree
    }
    const files = await identifySceneFolders(root, tree)
    describeAssetLocations(files)
    return files
  }

  /** Edit folders and files only inside the active project's media library. */
  async changeAssetFolder(key, operation) {
    const root = this.#root(key)
    await ensureModeFolders(root)
    if (typeof operation?.destination === 'string' && gameAssetLocation(operation.destination.split('/'), true)) await ensureGameFolders(root)
    await changeAssetFolder(root, operation)
  }

  /** Copy native picker or drag sources into the active project's asset folder. */
  async importAssetFiles(key, destination, paths) {
    const root = this.#root(key)
    if (typeof destination === 'string' && gameAssetLocation(destination.split('/'), true)) await ensureGameFolders(root)
    await importAssetFiles(root, destination, paths)
  }

  reveal(key, relative) { return projectPath(this.#root(key), relative) }

  /** Resolve the active project output directory through the normal path guard. */
  renderRoot(key) { return projectPath(this.#root(key), 'output/render') }

  /** Read an environment from the active project or the unsaved draft store. */
  renderEnvironment(hash, key) { return this.renderEnvironments.source(hash, key ? this.#root(key) : undefined) }

  /** Read a self-contained high-detail asset from the adopted folder.
   * The digest is verified at the broker and again by the decoder. */
  async readProjectModel(digest) {
    if(!this.#active || typeof digest!=='string' || !/^[a-f0-9]{64}$/.test(digest))
      throw Error('Open the model project before reading its media.')
    return require('./modelMedia.cjs').readModel(this.#active.folder, digest)
  }

  /** Only a currently adopted folder accepts new model content. */
  async writeProjectModel(key, digest, bytes) {
    return require('./modelMedia.cjs').writeModel(this.#root(key), digest, bytes)
  }

  /** Bind writes to the active key so a project switch cannot redirect an in-flight save. */
  writeSequenceFrame(key,digest,bytes) {
    return require('./sequenceMedia.cjs').writeSequenceFrame(this.#root(key),digest,bytes)
  }

  /** Resolve hash-only references inside the currently adopted project. */
  readSequenceFrame(digest) {
    if(!this.#active)throw Error('Open the project folder to read the render sequence.')
    return require('./sequenceMedia.cjs').readSequenceFrame(this.#active.folder,digest)
  }

  /** Read an owned project asset. Consumers such as thumbnail cards can lower
   * the byte budget without increasing the broker's project-wide asset limit. */
  async readAsset(key, relative, maxBytes = SCENE_LIMIT) {
    if (typeof relative !== 'string' || (!relative.startsWith('assets/') && !isSceneAssetPath(relative)
      && gameAssetLocation(relative.split('/'), false) !== 'entry')) throw new Error('Choose an asset inside the project.')
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('Choose a positive project asset size limit.')
    return new Uint8Array(await readBounded(projectPath(this.#root(key), relative), Math.min(maxBytes, SCENE_LIMIT)))
  }

  /** Reserve a unique download target synchronously before Chromium starts.
   * Built-in stills and frame sequences use output/render. */
  reserveDownload(filename) {
    if (!this.#active || typeof filename !== 'string') return null
    const extension = path.extname(filename).toLowerCase()
    if (!/^\.[a-z0-9]{1,10}$/.test(extension)) return null
    const runtime = filename.startsWith('chorono-runtime-') || /\.(?:runtime|web-player)(?:__session_[a-z0-9_-]+)?\.json$/i.test(filename)
    const render = /\.(?:png|jpe?g|webp|mp4|webm|zip)$/i.test(filename)
    if (!runtime && !render && !['.html', '.svg'].includes(extension)) return null
    const directory = runtime || extension === '.html' ? 'runtime' : render ? 'output/render' : 'output'
    const stem = safeName(path.basename(filename, path.extname(filename)), 'export')
    for (let count = 1; count <= 1000; count++) {
      const relative = directory + '/' + stem + (count === 1 ? '' : '-' + count) + extension
      const target = projectPath(this.#active.folder, relative, true)
      try { fs.closeSync(fs.openSync(target, 'wx', 0o600)); return target }
      catch (error) { if (error.code !== 'EEXIST') throw error }
    }
    throw new Error('Too many exports share this name.')
  }
}

module.exports = { ProjectStore }
