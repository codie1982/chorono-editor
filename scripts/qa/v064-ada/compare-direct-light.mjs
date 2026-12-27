/** Run after check-toon.cjs on two builds using the same frozen inputs.
 * Lock the CPU reference, alpha, camera and native settings. Measure the
 * two differences of differences in display levels, not physical energy. */
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { capture, difference, rgba, sameAlpha } from './toon-capture.mjs'

const [before, after, output] = process.argv.slice(2)
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const report = { units: 'RGB8 display levels', shots: {} }
mkdirSync(output, { recursive: true })

/** Only the calibrated outline, point-shadow switch or lamp intensity may
 * differ within one shot. In particular never zero the emissive material. */
function validate(scene, variant, original) {
  const expected = structuredClone(original)
  const lamp = expected.lights.find(l => l.kind === 'point' && l.castShadow)
  assert.ok(lamp.intensity > 0 && expected.materials.some(m => m.outline.enabled))
  if (variant) for (const m of expected.materials) m.outline.enabled = false
  if (variant === 'Clear') lamp.castShadow = false
  if (variant === 'Dark') lamp.intensity = 0
  assert.deepEqual(scene, expected)
}

/** Signed GPU minus CPU channel averages on the same opaque support. */
function bias(cpu, gpu) {
  const sum = [0, 0, 0]
  for (let i = 0; i < cpu.length; i += 4) {
    assert.equal(cpu[i + 3], 255)
    for (let c = 0; c < 3; ++c) sum[c] += gpu[i + c] - cpu[i + c]
  }
  return sum.map(value => value / (cpu.length / 4))
}

for (const shot of ['Room', 'Night']) {
  const source = capture(join(before, shot, 'cpu'))
  const { width, height, quality } = source.settings
  assert.equal(quality.spp, 4)
  assert.equal(quality.samplerVersion, 'toon-tent-v1')
  assert.equal(quality.contourVersion, 'continuous-ink-v1')
  const box = [0, 0, width, height]
  const results = report.shots[shot] = { width, height, cpu: {}, camera: source.scene.cameras[0] }
  for (const [side, root] of [['before', before], ['after', after]]) {
    const info = read(join(root, 'comparison.json'))
    const pairs = {}
    for (const variant of ['', 'Clean', 'Clear', 'Dark']) {
      const key = shot + variant
      const dir = join(root, key)
      const native = capture(join(dir, 'cpu'))
      assert.deepEqual(native.settings, source.settings)
      validate(native.scene, variant, source.scene)
      const proof = { sha256: native.sha256, sceneHash: native.sceneHash, engine: native.engine }
      if (side === 'before') results.cpu[key] = proof
      else assert.deepEqual(proof, results.cpu[key])
      const cpuFile = join(dir, 'cpu', 'frame_000000.png')
      const gpuFile = join(dir, 'gpu.png')
      assert.ok(readFileSync(cpuFile).equals(readFileSync(join(before, key, 'cpu', 'frame_000000.png'))))
      const cpu = rgba(cpuFile, width, height), gpu = rgba(gpuFile, width, height)
      sameAlpha(cpu, gpu)
      const error = difference(width, box, cpu, gpu)
      assert.equal(error.pixels, width * height)
      assert.equal(error.mae, info[key].mean)
      report.renderer ??= info[key].renderer
      assert.equal(info[key].renderer, report.renderer)
      pairs[variant] = { cpu, gpu, error }
      if (!variant) {
        copyFileSync(cpuFile, join(output, shot + '-CPU.png'))
        copyFileSync(gpuFile, join(output, shot + '-' + side + '.png'))
      }
    }
    const { Clean, Clear, Dark } = pairs
    results[side] = {
      beauty: pairs[''].error, bias: bias(pairs[''].cpu, pairs[''].gpu),
      clean: Clean.error, cleanBias: bias(Clean.cpu, Clean.gpu),
      unshadowed: Clear.error, noPoint: Dark.error,
      shadow: difference(width, box, Clean.cpu, Clean.gpu, Clear.cpu, Clear.gpu),
      direct: difference(width, box, Dark.cpu, Dark.gpu, Clear.cpu, Clear.gpu),
    }
    if (shot === 'Room') {
      // Normalised rectangles from the 320 x 180 inspection grid, without ink.
      for (const [region, rect] of Object.entries({
        face: [96, 60, 180, 124], desk: [177, 120, 290, 165], shade: [202, 10, 295, 70],
      })) results[side][region] = difference(width, rect.map(v => Math.round(v * width / 320)), Clean.cpu, Clean.gpu)
    }
  }
  for (const name of ['beauty', 'clean', 'direct', 'shadow', 'noPoint', 'unshadowed']) {
    assert.ok(results.after[name].mae < results.before[name].mae, shot + ' ' + name)
  }
  assert.ok(results.after.cleanBias.every(x => Math.abs(x) < 0.5))
}
writeFileSync(join(output, 'metrics.json'), JSON.stringify(report, null, 2) + '\n')
