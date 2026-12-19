const { join } = require('node:path')
const { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, session, shell } = require('electron')
const { registerHub } = require('./hub/ipc.cjs')
const { openAccountWindow } = require('./hub/account-window.cjs')
const { registerProjects } = require('./project/ipc.cjs')
const { registerRender } = require('./render/ipc.cjs')
const { registerGameCheckpoints } = require('./game/checkpointIpc.cjs')
const { readModelMemory, saveModelMemory } = require('./project/modelMemory.cjs')
const { startEditorHost } = require('./editorHost.cjs')
const { DesktopCrashSpool, registerDesktopCrashes } = require('./diagnosticCrashes.cjs')
const { normalizeUpdateSite } = require('./updateSite.cjs')
const { registerUpdates } = require('./updates/ipc.cjs')
const { createUpdateRuntime } = require('./updates/runtime.cjs')
const { scheme, exampleArgument } = require('./examples/protocol.cjs')
const { createExampleCatalog } = require('./examples/catalog.cjs')
const { createExampleLaunchQueue } = require('./examples/launchQueue.cjs')
const { registerExamples } = require('./examples/ipc.cjs')

let host
let editorWindow
let quitting = false
let updateInstalling = () => false

const catalog = createExampleCatalog()
const launches = createExampleLaunchQueue({
  accept: target => catalog.accept(target),
  notify: () => {
    const contents = editorWindow?.webContents
    if (!contents || contents.isDestroyed()) return
    try { contents.send('chorono:example-available') }
    catch { /* A recreated editor will claim the queued request when it starts. */ }
  },
  report: reportExampleError,
})

/** Show structured launch errors without displaying the untrusted link. */
function reportExampleError(error) {
  void app.whenReady().then(() => {
    if (quitting) return
    const options = { type: 'warning', message: 'Could not open Chorono example', detail: error.message }
    return editorWindow ? dialog.showMessageBox(editorWindow, options) : dialog.showMessageBox(options)
  }).catch(() => {})
}

/** Pass launch inputs to the primary queue even before the renderer exists. */
function openExampleLink(uri) {
  if (uri && !quitting && !updateInstalling()) void launches.receive(uri)
}

const officialProfiles = new Set([
  'https://x.com/chorono82', 'https://www.youtube.com/@chorono-z2y', 'https://www.instagram.com/choronoofficial/',
])

/** Only the editor opens blank panel windows. Allowlisted official content and
 * social profiles open in the system browser through Electron's shell. */
function handleWindowOpen({ url, frameName }, allowPanels) {
  const target = new URL(url)
  if (allowPanels && target.href === 'about:blank' && /^chorono-panel-[a-z][a-z0-9-]{0,63}$/i.test(frameName)) {
    const export3d = frameName === 'chorono-panel-model-export3d'
    const export2d = frameName === 'chorono-panel-graphics-export2d'
    const particleGraph = frameName.endsWith('-graphics-particleGraph')
    const snapPanel = frameName.endsWith('-modeling-snap')
    return { action: 'allow', overrideBrowserWindowOptions: {
      width: export3d ? 1100 : export2d ? 840 : particleGraph ? 1220 : snapPanel ? 440 : 500, height: export3d ? 730 : export2d ? 720 : particleGraph ? 800 : snapPanel ? 470 : 640, minWidth: 320, minHeight: 280, useContentSize: true,
      backgroundColor: '#0b1220', title: 'Chorono Panel', autoHideMenuBar: true,
      fullscreenable: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    } }
  }
  const officialPage = target.origin === 'https://www.chorono.com' && /^(?:\/docs(?:\/|$)|\/blog(?:\/|$)|\/animations(?:\/|$)|\/dashboard(?:\/|$))/.test(target.pathname)
  const officialRelease = target.origin === 'https://github.com' &&
    /^\/codie1982\/chorono-editor\/releases\/tag\/v[0-9][a-z0-9.+-]{0,80}$/i.test(target.pathname)
  if (!target.username && !target.password && (officialPage || officialRelease || officialProfiles.has(target.href))) {
    void shell.openExternal(target.href).catch(error => console.error('Could not open the official Chorono link:', error))
  }
  return { action: 'deny' }
}

/** Opens the installed editor in a sandboxed renderer, restricted to the
 * authenticated bundled origin. Folder projects and their managed downloads
 * use a separate command boundary owned by the main process.
 */
async function launchEditor() {
  const partition = session.fromPartition('persist:chorono-editor')
  const profile = app.getPath('userData')
  const installedProduction = app.isPackaged && !process.env.CHORONO_DESKTOP_SMOKE_PORT && process.env.CHORONO_DEV_MODE !== '1'
  const updateRuntime = createUpdateRuntime({ app, profile, enabled: installedProduction })
  if (await updateRuntime.activateInstalled(() => !launches.busy()) || quitting) return
  if (installedProduction && process.platform === 'win32' && !app.isDefaultProtocolClient(scheme)) {
    app.setAsDefaultProtocolClient(scheme)
  }
  const crashes = installedProduction ? new DesktopCrashSpool(profile) : undefined
  const { gib, mode } = await readModelMemory(profile)
  require('./project/modelMemory.cjs').configureModelMemory(gib, mode)
  const modelMemory = `${gib},${mode}`
  host = startEditorHost(process.resourcesPath, profile, error => {
    if (editorWindow && !quitting) { crashes?.record('desktop.host-error'); fail(error) }
  }, modelMemory)
  host.connect(partition)
  await host.ready()
  if (quitting) return

  partition.setPermissionRequestHandler((_contents, _permission, decide) => decide(false))
  partition.setPermissionCheckHandler(() => false)
  editorWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 820, minHeight: 560, useContentSize: true,
    show: false, backgroundColor: '#0b1220', title: 'Chorono Editor',
    webPreferences: {
      session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false,
      preload: join(__dirname, 'preload.cjs'),
      additionalArguments: [
        `--chorono-model-memory=${modelMemory}`,
        installedProduction ? '--chorono-desktop-production' : '--chorono-desktop-test',
        installedProduction && process.env.CHORONO_ANALYTICS_DISABLED !== '1'
          ? '--chorono-analytics-production' : '--chorono-analytics-test',
      ],
    },
  })
  if (crashes) registerDesktopCrashes({ app, ipcMain, contents: editorWindow.webContents, origin: host.origin, spool: crashes })
  let hub
  const projects = registerProjects({
    window: editorWindow, origin: host.origin, profile, documents: app.getPath('documents'),
    onCreated: project => hub?.track(project), onAssetsChanged: (key, operation) => hub?.queue(key, operation),
  })
  hub = registerHub({ ipcMain, safeStorage, shell, dialog, window: editorWindow, origin: host.origin, profile, projects, installedProduction, appVersion: app.getVersion(),
    openAlternate: attempt => openAccountWindow({ BrowserWindow, session, parent: editorWindow }, attempt),
  })
  const renderBusy = registerRender({ window: editorWindow, origin: host.origin, runtime: join(process.resourcesPath, 'chorono-render'), profile, projects })
  registerExamples({ window: editorWindow, origin: host.origin, catalog, launches })
  const updates = registerUpdates({
    window: editorWindow, origin: host.origin, profile, renderBusy, exampleBusy: launches.busy, runtime: updateRuntime,
  })
  updateInstalling = updates.isInstalling
  const allowed = url => new URL(url).origin === host.origin
  const contents = editorWindow.webContents
  require('./project/pressure.cjs').watchPressure(contents, allowed)
  ipcMain.handle('chorono:save-model-memory', (event, value) => {
    const frame = event.senderFrame
    if (event.sender !== contents || !frame || frame !== contents.mainFrame || !allowed(frame.url)) return false
    return saveModelMemory(profile, gib, value)
  })
  ipcMain.handle('chorono:open-update-site', async (event, value) => {
    const frame = event.senderFrame
    const url = normalizeUpdateSite(value)
    if (!url || event.sender !== contents || !frame || frame !== contents.mainFrame || !allowed(frame.url)) return false
    try { await shell.openExternal(url); return true } catch { return false }
  })
  registerGameCheckpoints({ window: editorWindow, profile, namespace: 'preview', allowsUrl: allowed })
  editorWindow.webContents.on('will-frame-navigate', event => {
    if (!allowed(event.url)) event.preventDefault()
  })
  editorWindow.webContents.on('will-redirect', (event, url) => {
    if (!allowed(url)) event.preventDefault()
  })
  editorWindow.webContents.setWindowOpenHandler(details => handleWindowOpen(details, true))
  editorWindow.webContents.on('did-create-window', child => {
    child.webContents.on('will-frame-navigate', event => event.preventDefault())
    child.webContents.on('will-redirect', event => event.preventDefault())
    child.webContents.setWindowOpenHandler(details => handleWindowOpen(details, false))
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Chorono Editor', submenu: [
      { role: 'about' }, { label: 'Check for Updates…', click: updates.checkFromMenu }, { type: 'separator' },
      { label: 'Settings…', accelerator: 'CommandOrControl+,', click: () => editorWindow?.webContents.send('chorono:open-settings') },
      { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]))
  editorWindow.once('ready-to-show', () => editorWindow?.show())
  editorWindow.once('closed', () => { editorWindow = undefined })
  // Install a previously downloaded release while no document is open.
  if ((!launches.busy() && await updates.installPendingOnLaunch()) || quitting || !editorWindow) return
  await editorWindow.loadURL(host.origin)
  await updateRuntime.confirmStartup()
  if (!quitting && editorWindow) updates.startBackgroundChecks()
}

/** Report a startup or runtime service error before releasing the process. */
function fail(error) {
  if (quitting) return
  console.error(error)
  dialog.showErrorBox('Chorono Editor', error.message)
  app.quit()
}

let initialLink
let argumentError
try { initialLink = exampleArgument(process.argv) } catch (error) { argumentError = error }

if (!app.requestSingleInstanceLock(initialLink ? { exampleLink: initialLink } : {})) app.quit()
else {
  app.on('open-url', (event, uri) => {
    if (typeof uri !== 'string' || !/^chorono:/i.test(uri)) return
    event.preventDefault()
    openExampleLink(uri)
  })
  app.on('second-instance', (_event, args, _directory, data) => {
    if (editorWindow?.isMinimized()) editorWindow.restore()
    editorWindow?.focus()
    try { openExampleLink(data?.exampleLink ?? exampleArgument(args)) }
    catch (error) { reportExampleError(error) }
  })
  if (argumentError) reportExampleError(argumentError)
  openExampleLink(initialLink)
  app.on('before-quit', () => { quitting = true; host?.stop() })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(() => {
    // The unpackaged Electron shell has no Chorono bundle icon.
    if (!app.isPackaged && app.dock) app.dock.setIcon(join(__dirname, 'branding', 'chorono-editor.png'))
    return launchEditor()
  }).catch(fail)
}
