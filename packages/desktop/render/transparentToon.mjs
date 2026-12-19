import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

/** Bundle the pinned engine without altering its source. SceneViewport owns
 * context alpha, capture clearing and restoration of interactive state. */
export async function bundleCapture(source, output) {
  await build({
    entryPoints: [fileURLToPath(new URL('capture.mjs', import.meta.url))],
    outfile: join(output, 'gpu-renderer.js'),
    bundle: true, alias: { 'chorono-render-source': source },
    platform: 'browser', format: 'esm', target: 'chrome140',
  })
}
