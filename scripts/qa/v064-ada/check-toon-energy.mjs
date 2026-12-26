import assert from 'node:assert/strict'
import { join } from 'node:path'
import { capture } from './toon-capture.mjs'

/** Restrict the four input scenes to the switches set by night-controls.mjs.
 * Camera, sample positions, alpha, geometry and emitter identities must match.
 * Each RGB channel is measured in premultiplied linear light. Eight float
 * epsilons cover addition and rounding at the largest operand's magnitude. */
function measure(root) {
  const frames = ['night', 'noPoint', 'noEmission', 'neither'].map(name => capture(join(root, name, 'cpu')))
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
