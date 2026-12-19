const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron')

// Keep desktop detection compatible with the editor and detached panels.
contextBridge.exposeInMainWorld('choronoDesktop', true)
const memoryArg = process.argv.find(arg => arg.startsWith('--chorono-model-memory='))
if (memoryArg) {
  const [gib, mode] = memoryArg.split('=')[1].split(',')
  let preference = mode
  let pressure = 'normal'
  const subscribers = new Set()
  ipcRenderer.on('chorono:pressure', (_, value) => {
    if (!['normal', 'elevated', 'critical'].includes(value)) return
    pressure = value
    for (const notify of subscribers) notify(value)
  })
  contextBridge.exposeInMainWorld('choronoModelMemory', {
    gib: Number(gib), mode, preference: () => preference,
    onPressure: notify => {
      subscribers.add(notify)
      notify(pressure)
      return () => { subscribers.delete(notify) }
    },
    save: async value => {
      const saved = await ipcRenderer.invoke('chorono:save-model-memory', value)
      if (saved) preference = value
      return saved
    },
  })
}
contextBridge.exposeInMainWorld('choronoDesktopEnvironment',
  process.argv.includes('--chorono-desktop-production') ? 'production' : 'test')
contextBridge.exposeInMainWorld('choronoOpenUpdateSite', url => ipcRenderer.invoke('chorono:open-update-site', url))
contextBridge.exposeInMainWorld('choronoDesktopZoom', () => webFrame.getZoomFactor())
// Main process marks installed production launches; renderer URL is always loopback.
contextBridge.exposeInMainWorld('choronoAnalyticsEnvironment',
  process.argv.includes('--chorono-analytics-production') ? 'production' : 'test')

contextBridge.exposeInMainWorld('choronoDiagnosticCrashes', {
  synchronize: generation => ipcRenderer.invoke('chorono:diagnostic-crashes', generation),
  acknowledge: (generation, id) => ipcRenderer.invoke('chorono:diagnostic-crashes', generation, id),
})

contextBridge.exposeInMainWorld('choronoGameCheckpoints', {
  read: key => ipcRenderer.invoke('chorono:game-checkpoint-read', key),
  compareAndSwap: (key, revision, next) => ipcRenderer.invoke('chorono:game-checkpoint-write', key, revision, next),
})

contextBridge.exposeInMainWorld('choronoRender', Object.fromEntries([
  'videoProfiles', 'formats', 'importScene', 'exportScene', 'pickHdr', 'capacity', 'begin', 'put', 'submit', 'list', 'cancel', 'retry', 'remove', 'save', 'live', 'frame', 'sample', 'channelArchive', 'exportOutput', 'cancelExport',
  'beginMovieFile', 'movieRecovery', 'putMovieAudio', 'finishMovieFile',
  'beginComposite', 'putComposite', 'finishComposite', 'beginFrameStream', 'finishFrameStream', 'getComposition', 'setComposition', 'removeMany', 'temporarySize',
].map(command => [command, (...args) => ipcRenderer.invoke('chorono:render', command, ...args)])))

/** Expose dedicated commands instead of generic IPC or filesystem access. */
contextBridge.exposeInMainWorld('choronoProjects', {
  list: () => ipcRenderer.invoke('chorono:projects', 'list'),
  chooseDefaultFolder: () => ipcRenderer.invoke('chorono:projects', 'chooseDefaultFolder'),
  resetDefaultFolder: () => ipcRenderer.invoke('chorono:projects', 'resetDefaultFolder'),
  onOpenSettings: callback => {
    const receive = () => callback()
    ipcRenderer.on('chorono:open-settings', receive)
    return () => ipcRenderer.removeListener('chorono:open-settings', receive)
  },
  chooseDestination: () => ipcRenderer.invoke('chorono:projects', 'chooseDestination'),
  create: input => ipcRenderer.invoke('chorono:projects', 'create', input),
  open: () => ipcRenderer.invoke('chorono:projects', 'open'),
  openRecent: key => ipcRenderer.invoke('chorono:projects', 'openRecent', key),
  compareSource: key => ipcRenderer.invoke('chorono:projects', 'compareSource', key),
  inspectRecent: key => ipcRenderer.invoke('chorono:projects', 'inspectRecent', key),
  readRecentPreview: (key, path) => ipcRenderer.invoke('chorono:projects', 'readRecentPreview', key, path),
  removeRecent: key => ipcRenderer.invoke('chorono:projects', 'removeRecent', key),
  activate: key => ipcRenderer.invoke('chorono:projects', 'activate', key),
  save: (key, scene, diskRevision, checkpoint, previews) => ipcRenderer.invoke('chorono:projects', 'save', key, scene, diskRevision, checkpoint, previews),
  saveSceneCopy: (name, text) => ipcRenderer.invoke('chorono:projects', 'saveSceneCopy', name, text),
  backupPreferences: () => ipcRenderer.invoke('chorono:projects', 'backupPreferences'),
  setBackupPreferences: value => ipcRenderer.invoke('chorono:projects', 'setBackupPreferences', value),
  saveAutomaticBackup: (key, scene, historyHashes) => ipcRenderer.invoke('chorono:projects', 'saveAutomaticBackup', key, scene, historyHashes),
  latestAutomaticBackup: key => ipcRenderer.invoke('chorono:projects', 'latestAutomaticBackup', key),
  rename: (key, name) => ipcRenderer.invoke('chorono:projects', 'rename', key, name),
  duplicate: key => ipcRenderer.invoke('chorono:projects', 'duplicate', key),
  trash: key => ipcRenderer.invoke('chorono:projects', 'trash', key),
  revealProject: key => ipcRenderer.invoke('chorono:projects', 'revealProject', key),
  tree: key => ipcRenderer.invoke('chorono:projects', 'tree', key),
  changeAssetFolder: (key, operation) => ipcRenderer.invoke('chorono:projects', 'changeAssetFolder', key, operation),
  importAssetFiles: (key, destination, files) => ipcRenderer.invoke('chorono:projects', 'importAssetFiles', key,
    destination, files.map(file => webUtils.getPathForFile(file))),
  readVersion: (key, path) => ipcRenderer.invoke('chorono:projects', 'readVersion', key, path),
  beginMediaCopy: () => ipcRenderer.invoke('chorono:projects','beginMediaCopy'),
  endMediaCopy: key => ipcRenderer.invoke('chorono:projects','endMediaCopy',key),
  prepareMedia: (key,copy,kind,hashes,bytes) => ipcRenderer.invoke('chorono:projects','prepareMedia',key,copy,kind,hashes,bytes),
  writeSequenceFrame: (key,digest,bytes) => ipcRenderer.invoke('chorono:projects','writeSequenceFrame',key,digest,bytes),
  writeProjectModel: (key,digest,bytes) => ipcRenderer.invoke('chorono:projects','writeProjectModel',key,digest,bytes),
  readProjectModel: digest => ipcRenderer.invoke('chorono:projects','readProjectModel',digest),
  readSequenceFrame: digest => ipcRenderer.invoke('chorono:projects','readSequenceFrame',digest),
  readAsset: (key, path, maxBytes) => ipcRenderer.invoke('chorono:projects', 'readAsset', key, path, maxBytes),
  reveal: (key, path) => ipcRenderer.invoke('chorono:projects', 'reveal', key, path),
  onFilesChanged: callback => {
    const receive = (_event, error) => callback(error)
    ipcRenderer.on('chorono:project-files-changed', receive)
    return () => ipcRenderer.removeListener('chorono:project-files-changed', receive)
  },
})

/** Keep the example-launch queue and all public catalog requests in the main process. */
contextBridge.exposeInMainWorld('choronoExamples', {
  list: page => ipcRenderer.invoke('chorono:examples', 'list', page),
  inspect: (collection, slug) => ipcRenderer.invoke('chorono:examples', 'inspect', collection, slug),
  load: target => ipcRenderer.invoke('chorono:examples', 'load', target),
  take: () => ipcRenderer.invoke('chorono:examples', 'take'),
  finish: () => ipcRenderer.invoke('chorono:examples', 'finish'),
  onAvailable: callback => {
    const receive = () => callback()
    ipcRenderer.on('chorono:example-available', receive)
    return () => ipcRenderer.removeListener('chorono:example-available', receive)
  },
})

/** Only expose status and bounded commands for the app-owned update candidate. */
contextBridge.exposeInMainWorld('choronoUpdates', {
  status: () => ipcRenderer.invoke('chorono:updates', 'status'),
  check: () => ipcRenderer.invoke('chorono:updates', 'check'),
  install: version => ipcRenderer.invoke('chorono:updates', 'install', version),
  onManualCheck: callback => {
    const receive = () => callback()
    ipcRenderer.on('chorono:updates-manual', receive)
    return () => ipcRenderer.removeListener('chorono:updates-manual', receive)
  },
  onState: callback => {
    const receive = (_event, value) => callback(value)
    ipcRenderer.on('chorono:updates-state', receive)
    return () => ipcRenderer.removeListener('chorono:updates-state', receive)
  },
})

// Main owns tokens and disk access. Only named Hub commands cross the bridge.
contextBridge.exposeInMainWorld('choronoHub', {
  ...Object.fromEntries(['renderRequest', 'renderRead', 'renderAbort', 'renderReveal']
    .map(command => [command, (...args) => ipcRenderer.invoke('chorono:hub', command, ...args)])),
  ...Object.fromEntries(['status', 'recordPreference', 'setLaunchSharing', 'signIn', 'signInDifferent', 'cancelSignIn', 'signOut', 'dashboard', 'search', 'storage', 'featured', 'exampleCollections', 'examples', 'example', 'loadExample', 'library', 'saveExample', 'files', 'refresh', 'discoverDownloads', 'reviewDownloads', 'approveDownloads', 'cancelDownloads', 'listDownloads', 'dismissDownload', 'importExample']
    .map(command => [command, (...args) => ipcRenderer.invoke('chorono:hub', command, ...args)])),
  onStatus: callback => {
    const receive = (_event, state) => callback(state)
    ipcRenderer.on('chorono:hub-status', receive)
    return () => ipcRenderer.removeListener('chorono:hub-status', receive)
  },
  onDownload: callback => {
    const receive = (_event, progress) => callback(progress)
    ipcRenderer.on('chorono:hub-download', receive)
    return () => ipcRenderer.removeListener('chorono:hub-download', receive)
  },
  onSync: callback => {
    const receive = (_event, key, state) => callback(key, state)
    ipcRenderer.on('chorono:hub-sync-status', receive)
    return () => ipcRenderer.removeListener('chorono:hub-sync-status', receive)
  },
})
