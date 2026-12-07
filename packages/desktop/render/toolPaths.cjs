const { join } = require('node:path')

/** Resolve bundled tools for the application's native operating system. */
function nativeTool(runtime, name) {
  return join(runtime, 'native', process.platform === 'win32' ? `${name}.exe` : name)
}

/** Resolve the converter executable inside the packaged Blender distribution. */
function blenderTool(runtime) {
  if (process.platform === 'darwin') return join(runtime, 'converters', 'Blender.app', 'Contents', 'MacOS', 'Blender')
  return join(runtime, 'converters', 'Blender', process.platform === 'win32' ? 'blender.exe' : 'blender')
}

module.exports = { nativeTool, blenderTool }
