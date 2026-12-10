const { lstat } = require('node:fs/promises')
const { join } = require('node:path')
const { readArtifact } = require('./artifact.cjs')
const { streamInstaller } = require('./streamInstaller.cjs')

const installRoot = '/opt/Chorono Editor'
const installer = join(installRoot, 'resources', 'update-assets', 'install-deb.py')

/** Ask PolicyKit to install from the system-owned DEB installation only. The
 * elevated tool receives signed data and streamed bytes, never a user file path,
 * and independently authenticates both before calling the package manager. */
async function installUbuntuUpdate(execPath, file, release, signal) {
  if (execPath !== join(installRoot, 'chorono-editor')) throw new Error('Install the Chorono DEB to enable automatic Ubuntu updates.')
  for (const path of ['/opt', installRoot, join(installRoot, 'resources'), join(installRoot, 'resources', 'update-assets'), installer]) {
    const stat = await lstat(path)
    const expectedType = path === installer ? stat.isFile() : stat.isDirectory()
    if (!expectedType || stat.uid !== 0 || (stat.mode & 0o022)) throw new Error('The system update installer is unavailable.')
  }
  async function* input() {
    yield Buffer.from(JSON.stringify(release.envelope) + '\n')
    yield* readArtifact(file, signal)
  }
  const code = await streamInstaller('/usr/bin/pkexec', ['--disable-internal-agent', installer], input(), signal)
  if (code === 126) throw new Error('Ubuntu update authorization was canceled.')
  if (code !== 0) throw new Error('Ubuntu could not authorize or install the verified update. Check the system package manager.')
}

module.exports = { installUbuntuUpdate }
