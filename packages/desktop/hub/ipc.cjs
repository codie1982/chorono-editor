const { describeDocument } = require('../project/document.cjs')
const { createHash } = require('node:crypto')
const { createHomeReader } = require('./home.cjs')
const { storage } = require('./sync-api.cjs')
const { createActivityReporter } = require('./activity.cjs')
const { createLaunchReporter } = require('./launch.cjs')
const { createChoiceQueue } = require('./choices.cjs')
const { createDownloads, projectMetadata } = require('./downloads.cjs')
const { captureSession, checkSpace } = require('./transfer-files.cjs')
const { desktopAccount, production } = require('./account.cjs')
const { createExampleCatalog } = require('../examples/catalog.cjs')
const { selection: validateExample } = require('../examples/protocol.cjs')
const { createProjectSync, json } = require('./project-sync.cjs')

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i

/** Attach narrow Hub commands to the existing trusted Editor main frame. */
function registerHub({ ipcMain, safeStorage, openAlternate, shell, dialog, window, origin, profile, projects, installedProduction, appVersion }) {
  const contents = window.webContents
  const send = (...args) => { if (!contents.isDestroyed()) contents.send(...args) }
  let sync, choices, launch, downloads, activity, renders, renderOwner
  let signingInFromGuest = false
  const account = desktopAccount({
    profile, safeStorage, openAlternate, openBrowser: url => shell.openExternal(url),
    focus: () => { if (window.isMinimized()) window.restore(); window.show(); window.focus() },
    changed: state => {
      if (renderOwner !== state.profile?.id) renders?.reset()
      renderOwner = state.profile?.id
      downloads?.invalidate()
      launch?.accountChanged()
      activity?.accountChanged()
      if (state.profile) void choices?.flush()
      if (signingInFromGuest && !state.signingIn && state.profile) void sync?.bindPending().catch(() => {})
      signingInFromGuest = state.signingIn && !state.profile
      send('chorono:hub-status', state)
    },
    configuration: installedProduction ? production : {
      issuer: process.env.CHORONO_DEV_OIDC_ISSUER || production.issuer,
      api: process.env.CHORONO_DEV_HUB_API || production.api,
      client: process.env.CHORONO_DEV_OIDC_CLIENT || production.client,
      web: process.env.CHORONO_DEV_HUB_WEB || production.web,
      auth: process.env.CHORONO_DEV_HUB_AUTH || production.auth,
    },
  })
  sync = createProjectSync({ profile, projects, account, changed: (key, state) => {
    send('chorono:hub-sync-status', key, state)
    if (state.status === 'synced' || state.status === 'conflict' || state.status === 'pending') send('chorono:project-files-changed')
  } })
  downloads = createDownloads({
    account, sync, progress: value => send('chorono:hub-download', value),
    changed: () => send('chorono:project-files-changed'),
    async chooseFolder() {
      const result = await dialog.showOpenDialog(window, { title: 'Choose destination for Hub assets',
        properties: ['openDirectory'] })
      return result.canceled ? null : result.filePaths[0]
    },
  })
  const catalog = createExampleCatalog(undefined, { pageSize: 100 })
  const featured = createExampleCatalog(undefined, { pageSize: 4 })
  const validatePage = page => {
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000) throw new Error('Invalid Hub page.')
    return page
  }
  async function saveExample(input, owner) {
    if (!owner) throw new Error('Sign in to use your library projects.')
    const { collection, slug: key, variant } = validateExample(input)
    return account.request('/library/' + collection + '/' + key, {
      method: 'PUT', body: JSON.stringify({ variant }), headers: { 'Content-Type': 'application/json' },
    }, owner).then(json)
  }
  /** Confirm even a single library source before fetching its body. Import
   * routing uses the verified document kind, never the caller's current mode. */
  async function loadLibraryProject(input, owner, target) {
    const selected = validateExample(input)
    const session = captureSession(account, owner)
    const remote = input.projectId && await projectMetadata(account, session, input.projectId)
    const asset = remote ? remote.assets.find(item => item.id === remote.exampleAssetId) : await catalog.metadata(selected)
    if (!asset || (remote && !uuid.test(asset.id)) || !Number.isSafeInteger(asset.size) || asset.size < 1)
      throw Error('The library project has no verified editable source.')
    const title = remote ? remote.name : asset.title
    const dest = target ? target.root + '/assets (matching document mode)' : 'Open in the editor'
    session.check()
    const decision = await dialog.showMessageBox(window, { type: 'question', buttons: ['Download', 'Not now'],
      cancelId: 1, defaultId: 1, message: 'Download ' + title + '?',
      detail: '1 file · ' + asset.size.toLocaleString('en') + ' bytes\\n' + dest })
    session.check()
    if (decision.response !== 0) return null
    if (target) await checkSpace(target.root, [asset])
    session.check()
    if (!remote) {
      const source = await catalog.load(selected, asset)
      session.check()
      return source
    }
    const latest = await projectMetadata(account, session, remote.id)
    if (latest.revision !== remote.revision || latest.exampleAssetId !== asset.id)
      throw Error('The library project changed. Review it again.')
    const bytes = await sync.download(remote, asset, owner)
    session.check()
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    describeDocument(JSON.parse(source))
    return { title, json: source }
  }
  if (installedProduction) {
    if (process.env.CHORONO_ANALYTICS_DISABLED !== '1') {
      launch = createLaunchReporter(account, appVersion, { profile, openBrowser: url => shell.openExternal(url) })
      activity = createActivityReporter(account, window, origin)
    }
    choices = createChoiceQueue({ profile, safeStorage, account, appVersion })
    choices.start()
  }
  const home = createHomeReader(account, sync)
  renders = require('./render.cjs').renderBridge(account, () => require('electron').app.getPath('downloads'), dir => shell.openPath(dir))
  const commands = {
    ...renders.commands,
    dashboard: home.summary,
    search: home.search,
    setLaunchSharing: (allowed, matching) => {
      launch?.setAllowed(allowed === true, matching === true)
      activity?.setAllowed(allowed === true)
    },
    recordPreference: (slug, decision) => choices?.record(slug, decision).catch(() => false) ?? false,
    status: async () => { await account.restore(); return account.state() },
    signIn: account.signIn,
    signInDifferent: account.signInDifferent,
    cancelSignIn: account.cancelSignIn,
    signOut: account.signOut,
    featured: () => featured.list(1),
    exampleCollections: catalog.collections,
    examples: page => catalog.list(validatePage(page)),
    example: (collection, key) => catalog.inspect(collection, key),
    loadExample: selection => loadLibraryProject(selection, account.state().profile?.id),
    library: (page, editable) => account.request('/library?page=' + validatePage(page) + (editable === true ? '&editable=1' : '')).then(json),
    storage: async owner => {
      const session = captureSession(account, owner)
      const { limitBytes, free } = await storage(account, owner)
      session.check()
      return { limitBytes, availableBytes: Math.max(0, free) }
    },
    files: page => account.request('/projects-assets?page=' + validatePage(page)).then(json),
    saveExample: input => saveExample(input, account.state().profile?.id),
    refresh: key => sync.refresh(key, true),
    discoverDownloads: downloads.discover,
    reviewDownloads: downloads.review,
    approveDownloads: downloads.approve,
    cancelDownloads: downloads.cancel,
    listDownloads: downloads.list,
    dismissDownload: downloads.dismiss,
    importExample: async (key, selection, folder) => {
      const owner = account.state().profile?.id
      if (!owner) throw new Error('Sign in to add examples from your library.')
      const { collection, slug: keyName, variant } = validateExample(selection)
      const session = captureSession(account, owner)
      const target = await sync.destination(key, owner)
      session.check()
      const result = await loadLibraryProject(selection, owner, target)
      if (!result) return null
      session.check()
      const scene = result.json
      const source = describeDocument(JSON.parse(scene))
      const mode = source.start?.kind ?? (source.kind === 'project' ? null : source.kind)
      if (!mode) throw new Error('Choose a document in the multi-mode project before importing.')
      const slot = 'assets/' + mode + '/'
      const destination = typeof folder === 'string' && folder.startsWith(slot) ? folder : slot + 'other'
      const identity = createHash('sha256').update([collection, keyName, variant].join('/')).digest('hex').slice(0, 16)
      const name = keyName.slice(0, 48) + '-' + variant + '-' + identity + (mode === 'image' ? '.choronoimage.json' : '.chorono.json')
      if ((await sync.destination(key, owner)).root !== target.root) throw Error('The project folder changed.')
      session.check()
      return sync.importBytes(key, destination, name, Buffer.from(scene), owner, true)
    },
  }
  ipcMain.handle('chorono:hub', (event, command, ...args) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin || !Object.hasOwn(commands, command)) throw new Error('Unknown Hub command.')
    const session = ['library', 'files', 'saveExample', 'loadExample', 'importExample'].includes(command)
      ? captureSession(account) : null
    return Promise.resolve(commands[command](...args)).then(value => {
      session?.check()
      return value
    })
  })
  sync.start()
  void account.restore()
  window.once('closed', () => {
    ipcMain.removeHandler('chorono:hub')
    launch?.setAllowed(false)
    activity?.stop()
    choices?.stop()
    downloads.invalidate(true)
    renders.reset()
    sync.stop()
    account.stop()
  })
  return {
    track: project => sync.track(project).catch(() => {}),
    queue: (key, operation) => operation && ['move', 'rename'].includes(operation.kind)
      ? sync.relocate(key, operation).catch(() => {}) : sync.queue(key),
  }
}
module.exports = { registerHub }
