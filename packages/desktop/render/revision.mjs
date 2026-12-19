import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Full source identity shared by local builds and supplied runtimes. */
export const renderRevision = '0e6fdcd856120ef4dfabc5cfe1e3718c5c8e7b14'

/** Check provenance before consuming a prebuilt bundle or publishing it. */
export async function verifyRenderRevision(root) {
  const actual = (await readFile(join(root, 'revision.txt'), 'utf8')).trim()
  if (actual !== renderRevision) throw Error('Rebuild Chorono Render at ' + renderRevision + '.')
}
