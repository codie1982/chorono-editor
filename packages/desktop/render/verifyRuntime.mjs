import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** The Electron main process loads this module synchronously before showing
 * its window. Read esbuild's Node named-export annotation without executing
 * the supplied bundle. A cached bridge built before sequence support can
 * have the right Render revision but lack the editor's ZIP exports.
 * This checks packaging only. Real render acceptance still needs the native tools. */
export async function verifyRenderBridge(directory) {
  const path = join(directory, 'renderVendor.cjs')
  const file = await stat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
    throw Error('Missing renderVendor.cjs in ' + directory, { cause: error })
  })
  if (!file.isFile() || !file.size) throw Error('Expected a nonempty renderVendor.cjs file in ' + directory)
  const source = await readFile(path, 'utf8')
  const annotation = source.slice(source.lastIndexOf('0 && (module.exports = {'))
  const names = /^0 && \(module\.exports = \{([^}]*)\}\)/.exec(annotation)?.[1]
  const exported = new Set(names?.split(',').map(name => name.trim()))
  const missing = ['Zip', 'ZipPassThrough'].filter(name => !exported.has(name))
  if (missing.length) throw Error(`Rebuild renderVendor.cjs in ${directory}. Missing exports: ${missing.join(', ')}.`)
}
