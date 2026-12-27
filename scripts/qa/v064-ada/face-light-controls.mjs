/** Render the same evaluated, single-model pose with isolated SDF and
 * directional shadow controls. Keep all test edits in a fresh directory.
 * Requires a frozen request, its package + CPU job, Electron and FFmpeg. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'
import { jcs, jsonHash } from '../../../../chorono-render/contracts/index.ts'

const [, , base, runtime, binary, destination] = process.argv
const output = resolve(destination)
const measured = join(output, 'measured')
const request = JSON.parse(readFileSync(join(base, 'request.json'), 'utf8'))
const source = request.packageRoot
const variants = [
  'standard',
  'faceOff',
  'protected',
  'shadow',
  'modelCastOff',
  'modelReceiveOff',
  'slotCastOff',
  'slotReceiveOff',
]
mkdirSync(output)
for (const variant of variants) {
  const scene = JSON.parse(readFileSync(join(source, 'scene.json'), 'utf8'))
  const job = JSON.parse(readFileSync(join(source, 'job.json'), 'utf8'))
  const model = scene.nodes.filter((n) => n.assetId)
  assert.equal(model.length, 1)
  const [binding] = model[0].materialOverrides
  assert.equal(model[0].materialOverrides.length, 1)
  const controls = scene.materials.find((m) => m.id === binding.materialId).toonControls
  const key = scene.lights.find((l) => l.id === controls.face.keyId)
  assert.equal(key.kind, 'directional')
  assert.ok(model[0].castShadow && model[0].receiveShadow)
  assert.ok(scene.lights.every((l) => !l.castShadow))
  assert.equal(job.quality.integratorVersion, 'toon-direct-v1.2')
  assert.equal(job.sceneHash, await jsonHash(scene))
  // The authored face slot opts out of receiving. Enable both flags in
  // all local controls before isolating a single switch per comparison.
  controls.castShadow = true
  controls.receiveShadow = true
  if (variant === 'faceOff') delete controls.face
  else if (variant === 'protected') controls.face.protectMask = controls.face.faceMask
  else if (variant !== 'standard') {
    key.castShadow = true
    if (variant === 'modelCastOff') model[0].castShadow = false
    if (variant === 'modelReceiveOff') model[0].receiveShadow = false
    if (variant === 'slotCastOff') controls.castShadow = false
    if (variant === 'slotReceiveOff') controls.receiveShadow = false
  }
  const dir = join(output, variant)
  mkdirSync(dir)
  cpSync(join(source, 'assets'), join(dir, 'assets'), { recursive: true, mode: constants.COPYFILE_FICLONE })
  job.sceneHash = await jsonHash(scene)
  writeFileSync(join(dir, 'scene.json'), jcs(scene))
  writeFileSync(join(dir, 'job.json'), jcs(job))
  writeFileSync(join(dir, 'request.json'), JSON.stringify({ ...request, packageRoot: dir }))
}
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
execFileSync(
  electron,
  [fileURLToPath(new URL('check-toon.cjs', import.meta.url)), runtime, output, measured, binary, ...variants],
  { env, stdio: 'inherit' },
)

/** Compare common opaque pixels only for shape statistics. The identity
 * checks below cover every RGBA byte, including partially covered edges.
 * Count visible changes of >=8 levels and return their output-pixel centroid. */
function difference(a, b, width) {
  assert.equal(a.length, b.length)
  let opaque = 0,
    changed = 0,
    x = 0,
    y = 0,
    peak = 0
  for (let i = 0; i < a.length; i += 4) {
    assert.equal(a[i + 3], b[i + 3])
    if (a[i + 3] !== 255) continue
    opaque++
    const delta = Math.max(...[0, 1, 2].map((c) => Math.abs(b[i + c] - a[i + c])))
    peak = Math.max(peak, delta)
    if (delta < 8) continue
    changed++
    x += ((i / 4) % width) + 0.5
    y += Math.floor(i / 4 / width) + 0.5
  }
  assert.ok(changed > 0 && changed < opaque)
  return { opaque, changed, peak, centroidPx: [x / changed, y / changed] }
}
const report = {}
for (const [backend, file] of [
  ['cpu', 'cpu/frame_000000.png'],
  ['gpu', 'gpu.png'],
]) {
  const rgba = (variant) =>
    execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', join(measured, variant, file), '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'],
      { maxBuffer: 64 * 1024 ** 2 },
    )
  const base = rgba('standard'),
    off = rgba('faceOff'),
    width = request.settings.width
  assert.equal(base.length, width * request.settings.height * 4)
  assert.ok(off.equals(rgba('protected')), backend + ' full protection differs from disabled SDF')
  for (const variant of variants.slice(4)) assert.ok(base.equals(rgba(variant)), backend + ' ' + variant)
  report[backend] = { face: difference(base, off, width), shadow: difference(base, rgba('shadow'), width) }
}
writeFileSync(join(measured, 'shadow.json'), JSON.stringify(report, null, 2))
console.log(report)
