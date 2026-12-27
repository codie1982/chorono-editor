import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Full source identity shared by local builds and supplied runtimes. */
export const renderRevision = '4f550ba1b2411d19ea3b6373a217de04e46080ee'

/** Check provenance before consuming a prebuilt bundle or publishing it. */
export async function verifyRenderRevision(root) {
  const actual = (await readFile(join(root, 'revision.txt'), 'utf8')).trim()
  if (actual !== renderRevision) throw Error('Rebuild Chorono Render at ' + renderRevision + '.')
}
