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

test('desktop targets share the exact renderer revision and reject stale installations', async t => {
  const { readFile } = await import('node:fs/promises')
  const { verifyRenderRevision, renderRevision } = await import('./revision.mjs')
  const root = await mkdtemp(join(tmpdir(), 'render-revision-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'revision.txt')
  await writeFile(file, renderRevision.slice(0, 7))
  await assert.rejects(verifyRenderRevision(root), /Rebuild/)
  await writeFile(file, renderRevision + '\n')
  await verifyRenderRevision(root)
  const workflow = await readFile(new URL('../../../.github/workflows/desktop-release.yml', import.meta.url), 'utf8')
  const regression = await readFile(new URL('../../../.github/workflows/editor-regression.yml', import.meta.url), 'utf8')
  for (const config of [workflow, regression]) {
    assert.ok(config.includes('ref: ' + renderRevision))
    assert.ok(config.includes('-DCHORONO_OIDN_ROOT='))
  }
  assert.doesNotMatch(workflow.slice(workflow.indexOf('Check out the pinned'),workflow.indexOf('Restore the verified')), /if: inputs.mode/)
})
