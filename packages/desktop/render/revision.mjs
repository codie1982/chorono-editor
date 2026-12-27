import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Full source identity shared by local builds and supplied runtimes. */
export const renderRevision = 'cd045e03ba5c25e3d67274917c4b1a7683383fe0'

/** Check provenance before consuming a prebuilt bundle or publishing it. */
export async function verifyRenderRevision(root) {
  const actual = (await readFile(join(root, 'revision.txt'), 'utf8')).trim()
  if (actual !== renderRevision) throw Error('Rebuild Chorono Render at ' + renderRevision + '.')
}
