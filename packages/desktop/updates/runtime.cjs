const { createHash } = require('node:crypto')
const { isAbsolute, join } = require('node:path')
const { autoUpdater } = require('electron')
const { updateTarget } = require('./targets.cjs')
const { installMacUpdate } = require('./installMacUpdate.cjs')
const { installUbuntuUpdate } = require('./installUbuntuUpdate.cjs')
const { WindowsUpdateStore } = require('./installWindowsUpdate.cjs')

/** Load only the packaged trust for the executable's native OS and architecture. */
function loadTrust(target) {
  if (!target) return
  try {
    const trust = require('./trust.json')
    if (trust.target === target) return trust
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') console.error('Could not load release trust:', error.message)
  }
}

/** Bind signed release detection to the native platform installer and the app's
 * lifetime. Windows activation is resolved before mounting a workspace and a
 * prepared Windows version becomes the default only after it opens. */
function createUpdateRuntime({ app, profile, enabled }) {
  const trust = enabled ? loadTrust(updateTarget(process.platform, process.arch)) : undefined
  const manifest = trust && require('./manifest.cjs')
  const version = app.getVersion()
  const execPath = app.getPath('exe')
  const mac = trust?.target.startsWith('mac-') ?? false
  const feed = trust && (signal => manifest.fetchUpdateManifest(
    new URL('/api/v1/editor/updates/' + trust.channel + '/' + trust.target, 'https://api.chorono.com'), trust, version, signal))
  const windows = trust?.target === 'windows-x64'
    ? new WindowsUpdateStore(windowsCache(profile), (envelope, installed) => manifest.readUpdateManifest(envelope, trust, installed))
    : undefined

  /** Schedule the replacement process after this instance releases its lock. */
  function restart(executable) {
    app.relaunch({ execPath: executable, args: process.argv.slice(1) })
    app.quit()
  }

  return {
    target: trust?.target, mac, feed,
    async activateInstalled(canRestart = () => true) {
      if (!canRestart()) return false
      const executable = await windows?.activatedExecutable(version)
      if (!executable || !canRestart()) return false
      restart(executable)
      return true
    },
    async confirmStartup() {
      try { await windows?.confirmStartup(execPath, version) }
      catch (error) { console.error('Could not confirm Windows update startup:', error.message) }
    },
    async install(file, release, signal) {
      if (mac) return installMacUpdate(autoUpdater, file, release, signal)
      if (windows) return restart(await windows.prepare(file, release, signal))
      await installUbuntuUpdate(execPath, file, release, signal)
      restart(execPath)
    },
  }
}

/** Keep expanded portable binaries out of roaming data when Windows supplies
 * a local location. Updates for separate Electron profiles remain isolated. */
function windowsCache(profile) {
  const local = process.env.LOCALAPPDATA
  if (!local || !isAbsolute(local)) return join(profile, 'updates', 'windows')
  const key = createHash('sha256').update(profile.toLowerCase()).digest('hex').slice(0, 16)
  return join(local, 'Chorono Editor', 'versions', key)
}

module.exports = { createUpdateRuntime }
