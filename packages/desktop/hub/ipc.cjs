const { storage } = require('./sync-api.cjs')
const { searchHub } = require('./search.cjs')
const { createActivityReporter } = require('./activity.cjs')
const { createLaunchReporter } = require('./launch.cjs')
const { createChoiceQueue } = require('./choices.cjs')
const { basename } = require('node:path').posix
const { desktopAccount, production } = require('./account.cjs')
const { createExampleCatalog } = require('../examples/catalog.cjs')
const { selection: validateExample } = require('../examples/protocol.cjs')
const { createProjectSync, json } = require('./project-sync.cjs')

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i

/** Attach narrow Hub commands to the existing trusted Editor main frame. */
function registerHub({ ipcMain, safeStorage, shell, window, origin, profile, projects, installedProduction, appVersion }) {
  const contents = window.webContents
  const send = (...args) => { if (!contents.isDestroyed()) contents.send(...args) }
  let sync, choices, launch, activity
  let wasSigningIn = false
  const account = desktopAccount({
    profile, safeStorage, openBrowser: url => shell.openExternal(url),
    focus: () => { if (window.isMinimized()) window.restore(); window.show(); window.focus() },
    changed: state => {
      launch?.accountChanged()
      activity?.accountChanged()
      if (state.profile) void choices?.flush()
      if (wasSigningIn && state.profile) void sync?.bindPending().catch(() => {})
      wasSigningIn = state.signingIn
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
  const catalog = createExampleCatalog(undefined, { pageSize: 100 })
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
  async function loadLibraryProject(input, owner) {
    const entry = await saveExample(input, owner)
    if (!uuid.test(entry.projectId ?? '')) throw new Error('The library project is not available.')
    const project = await account.request('/projects/' + entry.projectId, {}, owner).then(json)
    const asset = project.assets.find(item => item.id === project.exampleAssetId)
    if (!asset || !uuid.test(asset.id)) throw new Error('The library project has no editable scene.')
    const bytes = await sync.download(project, asset, owner)
    return { title: project.name, json: bytes.toString('utf8') }
  }

  if (installedProduction) {
    if (process.env.CHORONO_ANALYTICS_DISABLED !== '1') {
      launch = createLaunchReporter(account, appVersion)
      activity = createActivityReporter(account, window, origin)
    }
    choices = createChoiceQueue({ profile, safeStorage, account, appVersion })
    choices.start()
  }
  const commands = {
    setLaunchSharing: allowed => {
      launch?.setAllowed(allowed === true)
      activity?.setAllowed(allowed === true)
    },
    recordPreference: (slug, decision) => choices?.record(slug, decision).catch(() => false) ?? false,
    status: async () => { await account.restore(); return account.state() },
    signIn: account.signIn,
    signOut: account.signOut,
    exampleCollections: catalog.collections,
    examples: page => catalog.list(validatePage(page)),
    example: (collection, key) => catalog.inspect(collection, key),
    loadExample: selection => loadLibraryProject(selection, account.state().profile?.id),
    library: (page, editable) => account.request('/library?page=' + validatePage(page) + (editable === true ? '&editable=1' : '')).then(json),
    search: (owner, scope, filters, page) => searchHub(account, owner, scope, filters, page),
    storage: async owner => {
      const { limitBytes, free } = await storage(account, owner)
      return { limitBytes, availableBytes: Math.max(0, free) }
    },
    files: page => account.request('/projects-assets?page=' + validatePage(page)).then(json),
    saveExample: input => saveExample(input, account.state().profile?.id),
    refresh: key => sync.refresh(key, true),
    importFile: async (key, projectId, assetId, folder, expectedOwner, revision) => {
      const owner = account.state().profile?.id
      if (!owner || expectedOwner !== owner || !uuid.test(projectId) || !uuid.test(assetId)) throw new Error('Choose an asset from your library.')
      const project = await account.request('/projects/' + projectId, {}, owner).then(json)
      if (revision !== undefined && project.revision !== revision) throw new Error('The project changed. Refresh the search before importing.')
      const asset = project.assets.find(item => item.id === assetId)
      if (!asset) throw new Error('The selected file is no longer available.')
      const bytes = await sync.download(project, asset, owner)
      return sync.importBytes(key, folder, basename(asset.path), bytes, owner)
    },
    importExample: async (key, selection, folder) => {
      const owner = account.state().profile?.id
      if (!owner) throw new Error('Sign in to add examples from your library.')
      const { slug: keyName, variant } = validateExample(selection)
      const { json: scene } = await loadLibraryProject(selection, owner)
      return sync.importBytes(key, folder, keyName + '-' + variant + '.chorono.json', Buffer.from(scene), owner)
    },
  }
  ipcMain.handle('chorono:hub', (event, command, ...args) => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin || !Object.hasOwn(commands, command)) throw new Error('Unknown Hub command.')
    return commands[command](...args)
  })
  sync.start()
  void account.restore()
  window.once('closed', () => {
    ipcMain.removeHandler('chorono:hub')
    launch?.setAllowed(false)
    activity?.stop()
    choices?.stop()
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
