import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Full source identity shared by local builds and supplied runtimes. */
export const renderRevision = '938fbbd3b8a5e3a731ef722f0fddf47c31e06a2a'

/** Check provenance before consuming a prebuilt bundle or publishing it. */
export async function verifyRenderRevision(root) {
  const actual = (await readFile(join(root, 'revision.txt'), 'utf8')).trim()
  if (actual !== renderRevision) throw Error('Rebuild Chorono Render at ' + renderRevision + '.')
}
