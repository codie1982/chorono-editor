const { contextBridge, ipcRenderer } = require('electron')

// The sandboxed Player exposes only the checkpoint port. Main verifies the Game and frame.
contextBridge.exposeInMainWorld('choronoGameCheckpoints', {
  read: key => ipcRenderer.invoke('chorono:game-checkpoint-read', key),
  compareAndSwap: (key, revision, next) => ipcRenderer.invoke('chorono:game-checkpoint-write', key, revision, next),
})
