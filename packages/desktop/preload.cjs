const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron')

// Keep desktop detection compatible with the editor and detached panels.
contextBridge.exposeInMainWorld('choronoDesktop', true)
contextBridge.exposeInMainWorld('choronoDesktopZoom', () => webFrame.getZoomFactor())
// Main process marks installed production launches; renderer URL is always loopback.
contextBridge.exposeInMainWorld('choronoAnalyticsEnvironment',
  process.argv.includes('--chorono-analytics-production') ? 'production' : 'test')

contextBridge.exposeInMainWorld('choronoGameCheckpoints', {
  read: key => ipcRenderer.invoke('chorono:game-checkpoint-read', key),
  compareAndSwap: (key, revision, next) => ipcRenderer.invoke('chorono:game-checkpoint-write', key, revision, next),
})

contextBridge.exposeInMainWorld('choronoRender', Object.fromEntries([
  'formats', 'importScene', 'exportScene', 'pickHdr', 'begin', 'put', 'submit', 'list', 'cancel', 'retry', 'frame', 'exportOutput', 'cancelExport',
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
  inspectRecent: key => ipcRenderer.invoke('chorono:projects', 'inspectRecent', key),
  readRecentPreview: (key, path) => ipcRenderer.invoke('chorono:projects', 'readRecentPreview', key, path),
  removeRecent: key => ipcRenderer.invoke('chorono:projects', 'removeRecent', key),
  activate: key => ipcRenderer.invoke('chorono:projects', 'activate', key),
  save: (key, scene, diskRevision, checkpoint, previews) => ipcRenderer.invoke('chorono:projects', 'save', key, scene, diskRevision, checkpoint, previews),
  rename: (key, name) => ipcRenderer.invoke('chorono:projects', 'rename', key, name),
  duplicate: key => ipcRenderer.invoke('chorono:projects', 'duplicate', key),
  trash: key => ipcRenderer.invoke('chorono:projects', 'trash', key),
  revealProject: key => ipcRenderer.invoke('chorono:projects', 'revealProject', key),
  tree: key => ipcRenderer.invoke('chorono:projects', 'tree', key),
  changeAssetFolder: (key, operation) => ipcRenderer.invoke('chorono:projects', 'changeAssetFolder', key, operation),
  importAssetFiles: (key, destination, files) => ipcRenderer.invoke('chorono:projects', 'importAssetFiles', key,
    destination, files.map(file => webUtils.getPathForFile(file))),
  readVersion: (key, path) => ipcRenderer.invoke('chorono:projects', 'readVersion', key, path),
  readAsset: (key, path, maxBytes) => ipcRenderer.invoke('chorono:projects', 'readAsset', key, path, maxBytes),
  reveal: (key, path) => ipcRenderer.invoke('chorono:projects', 'reveal', key, path),
  onFilesChanged: callback => {
    const receive = (_event, error) => callback(error)
    ipcRenderer.on('chorono:project-files-changed', receive)
    return () => ipcRenderer.removeListener('chorono:project-files-changed', receive)
  },
})
