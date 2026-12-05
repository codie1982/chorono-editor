const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { app, BrowserWindow, dialog, Menu, protocol, session } = require('electron')
const { ENTRY, gameResourceName, gameResponse, readGamePackage } = require('./package.cjs')
const { registerGameCheckpoints } = require('./checkpointIpc.cjs')

const SCHEME = 'chorono-game'
const { gameIdentity } = require('./package.json')
let gameWindow

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true,
} }])

/** Use a stable private player profile across versions of the same game. A
 * test or explicitly chosen Electron profile retains its own configured path. */
function useGameProfile() {
  if (!app.commandLine.hasSwitch('user-data-dir')) {
    const profile = join(app.getPath('appData'), 'Chorono Games', gameIdentity)
    mkdirSync(profile, { recursive: true })
    app.setPath('userData', profile)
  }
}

/** Serve verified files from one origin in a sandboxed renderer. The player
 * can access its scoped checkpoint bridge and its packaged resources. */
async function launchGame() {
  const game = await readGamePackage(join(process.resourcesPath, 'game'))
  if (game.identity !== gameIdentity) throw new Error('The bundle contains a different game.')
  const partition = session.fromPartition('persist:chorono-game-player')
  partition.setPermissionRequestHandler((_contents, _permission, decide) => decide(false))
  partition.setPermissionCheckHandler(() => false)
  partition.on('will-download', event => event.preventDefault())
  partition.webRequest.onBeforeRequest(({ url }, decide) => {
    decide({ cancel: !gameResourceName(url) && !url.startsWith('data:') && !url.startsWith('blob:') })
  })
  partition.protocol.handle(SCHEME, request => gameResponse(request, game.files))

  gameWindow = new BrowserWindow({
    title: game.name, width: 1120, height: 790, minWidth: 500, minHeight: 460,
    show: false, backgroundColor: '#10151e',
    webPreferences: { session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false,
      preload: join(__dirname, 'preload.cjs') },
  })
  registerGameCheckpoints({ window: gameWindow, profile: app.getPath('userData'), namespace: 'player', gameIdentity,
    allowsUrl: url => url === ENTRY })
  gameWindow.webContents.on('will-frame-navigate', event => {
    if (event.url !== ENTRY || !event.isMainFrame) event.preventDefault()
  })
  gameWindow.webContents.on('will-redirect', event => event.preventDefault())
  gameWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: game.name, submenu: [{ role: 'about' }, { role: 'hide' }, { role: 'quit' }] },
    { role: 'windowMenu' },
  ]))
  gameWindow.once('ready-to-show', () => gameWindow?.show())
  gameWindow.once('closed', () => { gameWindow = undefined })
  await gameWindow.loadURL(ENTRY)
}

if (!app.isPackaged || typeof gameIdentity !== 'string' || !/^[a-f0-9]{20}$/.test(gameIdentity)) app.quit()
else {
  useGameProfile()
  if (!app.requestSingleInstanceLock()) app.quit()
  else {
    app.on('window-all-closed', () => app.quit())
    app.on('second-instance', () => {
      if (gameWindow?.isMinimized()) gameWindow.restore()
      gameWindow?.focus()
    })
    app.whenReady().then(launchGame).catch(error => {
      console.error(error)
      dialog.showErrorBox('Could not open game', error.message)
      app.quit()
    })
  }
}
