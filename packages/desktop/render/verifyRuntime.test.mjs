import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyRenderBridge } from './verifyRuntime.mjs'

for (const fixture of ['missing', 'empty', 'directory', 'present']) {
  test('packaged editor Render bridge is ' + fixture, async t => {
    const root = await mkdtemp(join(tmpdir(), 'chorono-bridge-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    const bridge = join(root, 'renderVendor.cjs')
    if (fixture === 'directory') await mkdir(bridge)
    if (fixture === 'empty') await writeFile(bridge, '')
    if (fixture === 'present') {
      await writeFile(bridge, 'throw Error("must not execute package contents")')
      await verifyRenderBridge(root)
    } else await assert.rejects(verifyRenderBridge(root), /renderVendor\.cjs/)
  })
}
