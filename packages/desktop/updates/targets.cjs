/** Resolve the release feed only for the native OS and CPU combinations we ship. */
function updateTarget(platform, arch) {
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) return 'mac-' + arch
  if (platform === 'win32' && arch === 'x64') return 'windows-x64'
  if (platform === 'linux' && arch === 'x64') return 'linux-x64'
}

module.exports = { updateTarget }
