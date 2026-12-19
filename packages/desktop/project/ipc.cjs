const { dialog, ipcMain, shell } = require('electron')
const { safeName, parseScene } = require('./files.cjs')
const { saveSceneCopy } = require('./sceneExport.cjs')
const { ProjectStore } = require('./store.cjs')

/** The sandbox gets only project commands. File access is brokered through
 * native folder pickers or the app-owned Recent Projects index. */
function registerProjects({ window, origin, profile, documents, onCreated, onAssetsChanged }) {
  const store = new ProjectStore(profile, documents)
  const contents = window.webContents

  async function pickFolder(title, defaultPath, createDirectory = false) {
    const result = await dialog.showOpenDialog(window, {
      title, defaultPath, properties: createDirectory ? ['openDirectory', 'createDirectory'] : ['openDirectory'],
    })
    return result.canceled ? null : result.filePaths[0] ?? null
  }

  const handlers = {
    list: async () => ({ defaultFolder: await store.configuredDefaultFolder(), projects: await store.cards() }),
    chooseDefaultFolder: async () => {
      const folder = await pickFolder('Choose the default location for new projects', await store.configuredDefaultFolder(), true)
      if (folder) await store.setDefaultFolder(folder)
    },
    resetDefaultFolder: () => store.setDefaultFolder(null),
    chooseDestination: async () => {
      const folder = await pickFolder('Choose a location for the new project', undefined, true)
      return folder ? store.chooseDestination(folder) : null
    },
    create: async input => {
      const result = await store.create(input)
      await onCreated?.(result.project)
      return result
    },
    open: async () => {
      const folder = await pickFolder('Open a Chorono project folder')
      return folder ? store.openFolder(folder) : null
    },
    openRecent: key => store.openRecent(key),
    compareSource: key => store.compareSource(key),
    inspectRecent: key => store.inspectRecent(key),
    readRecentPreview: (key, relative) => store.readRecentPreview(key, relative),
    removeRecent: key => store.removeRecent(key),
    activate: key => store.activate(key),
    save: async (key, scene, diskRevision, checkpoint, previews) => {
      const result = await store.save(key, scene, diskRevision, checkpoint === true, previews)
      if (result.ok) onAssetsChanged?.(key)
      return result
    },
    saveSceneCopy: async (name, text) => {
      parseScene(text)
      const choice = await dialog.showSaveDialog(window, {
        title: 'Save Scene JSON', defaultPath: safeName(String(name).replace(/\.json$/i, ''), 'scene') + '.json',
        filters: [{ name: 'Chorono Scene', extensions: ['json'] }],
      })
      if (choice.canceled || !choice.filePath) return null
      return saveSceneCopy(choice.filePath, text)
    },
    backupPreferences: () => store.backups.preferences(),
    setBackupPreferences: value => store.backups.setPreferences(value),
    saveAutomaticBackup: (key, scene, historyHashes) => store.saveAutomaticBackup(key, scene, historyHashes),
    latestAutomaticBackup: key => store.latestAutomaticBackup(key),
    rename: (key, name) => store.rename(key, name),
    duplicate: async key => {
      const result = await store.duplicate(key)
      if (result) await onCreated?.(result)
      return result
    },
    trash: key => store.trash(key, async project => {
      const result = await dialog.showMessageBox(window, {
        type: 'warning', buttons: ['Cancel', 'Move to Trash'], defaultId: 0, cancelId: 0,
        message: 'Move “' + project.name + '” to the Trash?',
        detail: project.folder + '\n\nUnsaved edits to this project will be discarded.',
      })
      return result.response === 1
    }, folder => shell.trashItem(folder)),
    revealProject: async key => shell.showItemInFolder(await store.revealProject(key)),
    tree: key => store.tree(key),
    changeAssetFolder: async (key, operation) => {
      await store.changeAssetFolder(key, operation)
      await onAssetsChanged?.(key, operation)
    },
    importAssetFiles: async (key, destination, paths) => {
      await store.importAssetFiles(key, destination, paths)
      onAssetsChanged?.(key)
    },
    readVersion: (key, relative) => store.readVersion(key, relative),
    beginMediaCopy: () => store.beginMediaCopy(),
    endMediaCopy: key => store.endMediaCopy(key),
    prepareMedia: (key, copy, kind, hashes, bytes) => store.prepareMedia(key, copy, kind, hashes, bytes),
    writeSequenceFrame: (key,digest,bytes) => store.writeSequenceFrame(key,digest,bytes),
    writeProjectModel: (key, digest, bytes) => store.writeProjectModel(key, digest, bytes),
    readProjectModel: digest => store.readProjectModel(digest),
    readSequenceFrame: digest => store.readSequenceFrame(digest),
    readAsset: (key, relative, maxBytes) => store.readAsset(key, relative, maxBytes),
    reveal: (key, relative) => shell.showItemInFolder(store.reveal(key, relative)),
  }

  ipcMain.handle('chorono:projects', (event, command, ...args) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin || !Object.hasOwn(handlers, command)) {
      throw new Error('Unknown project command.')
    }
    return store.run(() => handlers[command](...args))
  })

  const projectDownload = (_event, item, sender) => {
    if (sender !== contents || !item.getURL().startsWith('blob:') || new URL(item.getURL()).origin !== origin) return
    try {
      const filename = store.reserveDownload(item.getFilename())
      if (!filename) return
      item.setSavePath(filename)
      item.once('done', () => {
        if (!contents.isDestroyed()) contents.send('chorono:project-files-changed')
      })
    } catch (error) {
      if (!contents.isDestroyed()) contents.send('chorono:project-files-changed', error.message)
    }
  }
  const partition = contents.session
  partition.on('will-download', projectDownload)
  window.once('closed', () => {
    partition.removeListener('will-download', projectDownload)
    ipcMain.removeHandler('chorono:projects')
    void store.run(() => store.disposeMediaCopy()).catch(() => {})
  })
  return store
}

module.exports = { registerProjects }
