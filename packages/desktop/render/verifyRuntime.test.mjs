import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { verifyRenderBridge } from './verifyRuntime.mjs'

for (const fixture of ['missing', 'empty', 'directory', 'stale', 'present']) {
  test('packaged editor Render bridge is ' + fixture, async t => {
    const root = await mkdtemp(join(tmpdir(), 'chorono-bridge-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    const bridge = join(root, 'renderVendor.cjs')
    if (fixture === 'directory') await mkdir(bridge)
    if (fixture === 'empty') await writeFile(bridge, '')
    if (fixture === 'present' || fixture === 'stale') {
      // Both identifiers exist in the stale bundle. Only one is exported.
      const names = fixture === 'present' ? 'Zip, ZipPassThrough' : 'Zip'
      const contents = `class Zip {}
        class ZipPassThrough {}
        export { ${names} }
        throw Error("must not execute package contents " + ZipPassThrough.name)`
      await build({ stdin: { contents }, outfile: bridge, bundle: true, format: 'cjs', platform: 'node' })
      if (fixture === 'stale') await assert.rejects(verifyRenderBridge(root), /renderVendor\.cjs.*ZipPassThrough/)
      else await verifyRenderBridge(root)
    } else await assert.rejects(verifyRenderBridge(root), /renderVendor\.cjs/)
  })
}
