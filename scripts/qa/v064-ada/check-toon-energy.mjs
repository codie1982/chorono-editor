import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Read a completed single-frame native capture from check-toon.cjs. Require
 * little-endian RGBA32F before display mapping. Reject substituted frames and
 * incomplete output rather than trying to reconstruct values from the PNG. */
function capture(root, variant) {
  const folder = join(root, variant, 'cpu')
  const read = name => JSON.parse(readFileSync(join(folder, name), 'utf8'))
  const pointer = read('job.json')
  assert.match(pointer.manifest, /^job\.g\d+\.json$/)
  const record = read(pointer.manifest)
  assert.equal(record.contentHash, pointer.contentHash)
  assert.equal(record.state, 'completed')
  assert.equal(record.completedFrames.length, 1)
  const [frame] = record.completedFrames
  const { sceneHash, jobId, ...settings } = record.job
  assert.ok(sceneHash && jobId)
  assert.equal(settings.quality.integratorVersion, 'toon-direct-v1.2')
  assert.equal(frame.format, 'rgba32f')
  assert.equal(frame.path, 'frame_000000.rgba32f')
  const bytes = readFileSync(join(folder, frame.path))
  assert.equal(bytes.length, settings.width * settings.height * 16)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), frame.sha256)
  return { bytes, scene: record.sceneSnapshot, settings, engine: record.engineBuildHash }
}

/** Restrict the four input scenes to the switches set by night-controls.mjs.
 * Camera, sample positions, alpha, geometry and emitter identities must match.
 * Each RGB channel is measured in premultiplied linear light. Eight float
 * epsilons cover addition and rounding at the largest operand's magnitude. */
function measure(root) {
  const frames = ['night', 'noPoint', 'noEmission', 'neither'].map(name => capture(root, name))
  const [{ scene, settings, engine }] = frames
  for (const [index, frame] of frames.entries()) {
    assert.equal(frame.engine, engine)
    assert.deepEqual(frame.settings, settings)
    const expected = structuredClone(scene)
    if (index & 1) for (const light of expected.lights) if (light.kind === 'point') light.intensity = 0
    if (index & 2) for (const m of expected.materials) if (m.id.startsWith('lamba_')) m.emissiveLinear = [0, 0, 0]
    assert.deepEqual(frame.scene, expected, 'Unexpected change outside the two light controls')
  }
  const [on, noPoint, noEmission, off] = frames.map(f => f.bytes)
  let point = 0, emission = 0, maxResidual = 0, sumResidual = 0
  for (let i = 0; i < on.length; i += 4) {
    const a = on.readFloatLE(i), b = noPoint.readFloatLE(i), c = noEmission.readFloatLE(i), d = off.readFloatLE(i)
    assert.ok(Number.isFinite(a + b + c + d), 'Nonfinite Toon sample')
    if (i % 16 === 12) {
      assert.ok(a === b && a === c && a === d, 'Lighting changed alpha')
      continue
    }
    const error = Math.abs(a - b - c + d)
    const scale = Math.max(1, Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d))
    assert.ok(error <= 8 * 2 ** -23 * scale, 'Direct light and material emission interact unexpectedly')
    maxResidual = Math.max(maxResidual, error)
    sumResidual += error
    point += a - b
    emission += a - c
  }
  assert.ok(point > 0 && emission > 0, 'Both switches must have a visible positive contribution')
  const pixels = on.length / 16
  return { pixels, engine, meanPoint: point / (3 * pixels), meanEmission: emission / (3 * pixels),
    maxResidual, meanResidual: sumResidual / (3 * pixels), alphaChanged: false }
}

assert.ok(process.argv[2], 'Pass the measured night directory')
console.log(JSON.stringify(measure(process.argv[2]), null, 2))
