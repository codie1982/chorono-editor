import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** The Electron main process loads this module synchronously before showing
 * its window. Verify the input and staged resources without executing them.
 * This checks packaging only. Real render acceptance still needs the native tools. */
export async function verifyRenderBridge(directory) {
  const path = join(directory, 'renderVendor.cjs')
  const file = await stat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
    throw Error('Missing renderVendor.cjs in ' + directory, { cause: error })
  })
  if (!file.isFile() || !file.size) throw Error('Expected a nonempty renderVendor.cjs file in ' + directory)
  await access(path, constants.R_OK)
}
