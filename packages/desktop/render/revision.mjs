import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Full source identity shared by local builds and supplied runtimes. */
export const renderRevision = '88957d2ed6ce59cc521d297f314899a2fff5a6b5'

/** Check provenance before consuming a prebuilt bundle or publishing it. */
export async function verifyRenderRevision(root) {
  const actual = (await readFile(join(root, 'revision.txt'), 'utf8')).trim()
  if (actual !== renderRevision) throw Error('Rebuild Chorono Render at ' + renderRevision + '.')
}
