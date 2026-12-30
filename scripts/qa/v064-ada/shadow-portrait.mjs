/** Freeze two Ada test portraits from the authored requests. The 86 pose
 * uses a brighter diagnostic studio light with its existing face material.
 * Write into a fresh output folder. No editor or source writes. */
import assert from 'node:assert/strict'
import { constants, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { jcs, jsonHash } from '../../../../chorono-render/contracts/index.ts'

const [base, folder, pose] = process.argv.slice(2)
assert.ok(['3', '86'].includes(pose))
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const request = read(join(base, 'request.json'))
const source = request.packageRoot
const studio = pose === '86'
const [width, height, size, x, y] = studio ? [720, 576, 0.948, -0.738, -0.465] : [560, 448, 0.906, -1.36, -0.426]
mkdirSync(folder)
for (const variant of studio ? ['lit', 'off'] : ['lit', 'off', 'clean', 'cleanOff']) {
  const scene = read(join(source, 'scene.json')),
    job = read(join(source, 'job.json'))
  assert.equal(job.sceneHash, await jsonHash(scene))
  assert.equal(job.quality.spp, 4)
  assert.equal(scene.cameras[0].nodeId, scene.nodes[0].id)
  assert.equal(scene.cameras[0].projection, 'orthographic')
  scene.cameras[0].orthoHeight = size
  const camera = scene.nodes[0].worldMatrix
  camera[12] = x
  camera[13] = y
  const material = scene.materials.find((m) => m.toonControls?.face)
  const key = scene.lights.find((l) => l.id === material.toonControls.face.keyId)
  assert.equal(key.kind, 'directional')
  if (studio) {
    scene.ambientColor = [0.826, 0.789, 0.9]
    key.intensity = 1.05
  }
  key.castShadow = variant === 'lit' || variant === 'clean'
  material.toonControls.receiveShadow = true
  material.outline.enabled = !variant.startsWith('clean')
  material.outline.widthPx = 1
  Object.assign(job, { width, height, sceneHash: await jsonHash(scene) })
  Object.assign(job.quality, { contourVersion: 'continuous-ink-v1', samplerVersion: 'toon-tent-v1' })
  const target = resolve(folder, variant)
  mkdirSync(target)
  cpSync(join(source, 'assets'), join(target, 'assets'), { recursive: true, mode: constants.COPYFILE_FICLONE })
  writeFileSync(join(target, 'scene.json'), jcs(scene))
  writeFileSync(join(target, 'job.json'), jcs(job))
  writeFileSync(
    join(target, 'request.json'),
    JSON.stringify({ ...request, settings: { ...request.settings, width, height }, packageRoot: target }),
  )
  if (studio || variant === 'off') continue
  for (const spp of [2, 128]) {
    const quality = { ...job.quality, spp }
    if (spp === 128) Object.assign(quality, { samplerVersion: 'stratified-hash-v2', seed: 9071 })
    writeFileSync(
      join(target, 'job-' + spp + '.json'),
      jcs({ ...job, quality, threads: spp === 128 ? 4 : job.threads }),
    )
  }
}
