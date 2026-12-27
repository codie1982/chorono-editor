/** Derive two registered cameras and three lighting controls from the frozen
 * night-controls package. Reuse immutable assets only within this new run. */
import assert from 'node:assert/strict'
import { constants, cpSync, linkSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { jcs, jsonHash } from '../../../../chorono-render/contracts/index.ts'

const [, , base, closeup, output, size = '960'] = process.argv
const width = Number(size), height = width * 9 / 16
assert.ok(Number.isSafeInteger(width) && width > 0 && Number.isInteger(height))
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const source = read(join(base, 'request.json'))
const model = read(join(source.packageRoot, 'scene.json'))
const original = read(join(base, 'job.json'))
const near = read(closeup)
assert.equal(original.sceneHash, await jsonHash(model))
assert.equal(original.quality.integratorVersion, 'toon-direct-v1.2')
assert.deepEqual(near.lights, model.lights)
assert.deepEqual(near.ambientColor, model.ambientColor)
assert.equal(model.lights.filter(l => l.kind === 'point' && l.castShadow).length, 1)
const out = resolve(output)
mkdirSync(out)
const shared = join(out, 'Room', 'assets')
for (const [shot, view] of [['Room', source.view], ['Night', near.view]]) {
  for (const variant of ['', 'Clean', 'Clear', 'Dark']) {
    const dir = join(out, shot + variant)
    mkdirSync(dir)
    const assets = join(dir, 'assets')
    if (assets === shared) {
      cpSync(join(source.packageRoot, 'assets'), shared, { recursive: true, mode: constants.COPYFILE_FICLONE })
    } else {
      mkdirSync(assets)
      for (const entry of readdirSync(shared, { withFileTypes: true })) {
        assert.ok(entry.isFile())
        linkSync(join(shared, entry.name), join(assets, entry.name))
      }
    }
    const scene = structuredClone(model)
    const camera = scene.cameras.find(c => c.id === view.cameraId)
    assert.equal(camera.projection, 'perspective')
    assert.equal(view.cameraId, original.cameraId)
    const node = scene.nodes.find(n => n.id === camera.nodeId)
    assert.ok(!node.parentId)
    node.worldMatrix = view.worldMatrix
    for (const key of ['near', 'far', 'fovYDegrees']) camera[key] = view[key]
    for (const m of scene.materials) {
      if (m.outline.enabled) m.outline.widthPx *= height / original.height
      if (variant) m.outline.enabled = false
    }
    const lamp = scene.lights.find(l => l.kind === 'point' && l.castShadow)
    if (variant === 'Clear') lamp.castShadow = false
    if (variant === 'Dark') lamp.intensity = 0
    const job = { ...original, width, height, sceneHash: await jsonHash(scene),
      quality: { ...original.quality, spp: 4, seed: 1, samplerVersion: 'toon-tent-v1', contourVersion: 'continuous-ink-v1' } }
    const settings = { ...source.settings, width, height, spp: 4, antiAliasing: 'high', toonProfile: 'toon-linear-v5' }
    writeFileSync(join(dir, 'job.json'), jcs(job))
    writeFileSync(join(dir, 'scene.json'), jcs(scene))
    writeFileSync(join(dir, 'request.json'), JSON.stringify({ ...source, settings, view, packageRoot: dir, output: join(dir,'gpu') }))
  }
}
