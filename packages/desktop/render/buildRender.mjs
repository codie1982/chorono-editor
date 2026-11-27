import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const here = fileURLToPath(new URL('.', import.meta.url))

/** Bundle the existing Chorono Render sequence contract and the macOS system
 * encoder adapter. The installed app uses this directory without a checkout,
 * external service, FFmpeg executable or development dependencies. */
export async function buildIntegratedRender(editorRoot) {
  const source = resolve(process.env.CHORONO_RENDER_CHECKOUT ?? join(editorRoot, '..', 'chorono-render'))
  const output = join(editorRoot, 'build', 'integrated-render')
  const { version } = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'))
  await mkdir(output, { recursive: true })
  await build({
    entryPoints: [join(here, 'importSequence.mjs')], outfile: join(output, 'importSequence.mjs'),
    alias: { 'chorono-render-sequence': join(source, 'companion/sequence-library.ts') },
    bundle: true, platform: 'node', format: 'esm', mainFields: ['module','main'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  })
  await promisify(execFile)('xcrun', ['swiftc', '-O', join(here, 'encodeSequence.swift'), '-o', join(output, 'encodeSequence')])
  await writeFile(join(output, 'version.txt'), `${version}\n`)
  return output
}
