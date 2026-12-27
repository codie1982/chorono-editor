/** Compare native captures of identical C15 emitter controls. The CPU path
 * is shared between builds. A separate transparent C16 shot uses two CPU
 * sample counts to distinguish coverage noise from systematic error. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { capture, difference, rgba, sameAlpha } from './toon-capture.mjs'

const [before, after, oldEdge, newEdge, low, high, output] = process.argv.slice(2)
const result = { units: '8-bit display levels', lights: {}, alpha: {} }
for (const kind of ['Spot', 'Area']) {
  const read = (suffix) => {
    const sub = kind + suffix,
      dir = join(after, sub, 'cpu')
    const { settings, scene } = capture(dir)
    const lamp = scene.lights.find((l) => l.kind === (kind === 'Spot' ? 'spot' : 'rectangle'))
    assert.equal(lamp.castShadow, suffix === '')
    assert.deepEqual([settings.width, settings.height], [480, 270])
    const cpu = rgba(join(dir, 'frame_000000.png'), 480, 270)
    const pair = [before, after].map((root) => rgba(join(root, sub, 'gpu.png'), 480, 270))
    for (const gpu of pair) sameAlpha(cpu, gpu)
    return { cpu, pair }
  }
  const on = read(''),
    off = read('Off')
  const score = (...args) => difference(480, [0, 0, 480, 270], ...args)
  const records = on.pair.map((gpu, i) => ({
    on: score(on.cpu, gpu),
    off: score(off.cpu, off.pair[i]),
    shadow: score(on.cpu, gpu, off.cpu, off.pair[i]),
  }))
  assert.ok(records[1].on.mae < records[0].on.mae)
  assert.ok(records[1].shadow.mae < records[0].shadow.mae)
  result.lights[kind] = { before: records[0], after: records[1] }
}
const pair = [oldEdge, newEdge].map((path) => rgba(path, 320, 180))
const source = capture(low)
for (const dir of [low, high]) {
  const { sceneHash, settings } = capture(dir)
  assert.equal(sceneHash, source.sceneHash)
  const ref = rgba(join(dir, 'frame_000000.png'), 320, 180)
  const scores = pair.map((gpu) => {
    let sum = 0,
      large = 0
    for (let i = 3; i < ref.length; i += 4) {
      const d = Math.abs(ref[i] - gpu[i])
      sum += d
      if (d > 32) large++
    }
    return { mae: sum / (320 * 180), large }
  })
  assert.ok(scores[1].mae < scores[0].mae)
  result.alpha[settings.quality.spp] = { before: scores[0], after: scores[1] }
}
writeFileSync(output, JSON.stringify(result, null, 2) + '\n')
