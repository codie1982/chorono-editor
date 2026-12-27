/** Compare the actual PNGs of matched CPU and hardware WebGL2 renders.
 * Restrict both sides to identical opaque support. Verify the linked native
 * captures, cameras, sampler budgets and alpha before scoring. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { capture } from './toon-capture.mjs'

const [root, output] = process.argv.slice(2)
const engines = new Map()
const frames = new Map()
const report = { units: 'display RGB levels (0–255)', bounds: '[left,top,right,bottom)', poses: {}, cpu: {} }

/** Decode once. Verify native hashes and group by pose/variant and budget. */
function frame(run, variant, gpu = false) {
  const reference = run === 'Ref'
  const folder = reference ? join(root, 'Ref-' + variant) : join(root, run, variant)
  const path = join(folder, gpu ? 'gpu.png' : reference ? 'frame_000000.png' : 'cpu/frame_000000.png')
  if (frames.has(path)) return frames.get(path)
  const studio = run.endsWith('86')
  const width = studio ? 720 : 560
  if (!gpu) {
    const current = capture(reference ? folder : join(folder, 'cpu'))
    const side = run.startsWith('New') ? 'after' : 'before'
    if (!engines.has(side)) engines.set(side, current.engine)
    assert.equal(current.engine, engines.get(side))
    const quality = current.settings.quality
    assert.equal(quality.spp, reference ? 128 : run.endsWith('2') ? 2 : 4)
    assert.equal(quality.samplerVersion, reference ? 'stratified-hash-v2' : 'toon-tent-v1')
    assert.equal(quality.contourVersion, 'continuous-ink-v1')
    assert.equal(current.settings.width, width)
    const base = capture(join(root, studio ? 'Old86' : 'Old', variant, 'cpu'))
    assert.equal(current.sceneHash, base.sceneHash)
    const expected = structuredClone(base.settings)
    expected.quality.spp = quality.spp
    if (reference) {
      Object.assign(expected.quality, { samplerVersion: 'stratified-hash-v2', seed: 9071 })
      expected.threads = 4
    }
    assert.deepEqual(current.settings, expected)
  }
  const pixels = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], {
    maxBuffer: 16 * 1024 ** 2,
  })
  assert.equal(pixels.length, width * (studio ? 576 : 448) * 4)
  frames.set(path, pixels)
  return pixels
}

/** Preserve the entire alpha plane, including antialiased silhouettes. */
function sameAlpha(a, b) {
  assert.equal(a.length, b.length)
  for (let i = 3; i < a.length; i += 4) if (a[i] !== b[i]) assert.fail('Alpha mismatch at pixel ' + (i - 3) / 4)
}

/** Compare two intensities or two attenuations (off minus on).
 * Squared errors weight sporadic shadow spikes more heavily than MAE. */
function difference(width, box, a, b, offA = null, offB = null) {
  let n = 0,
    sum = 0,
    squares = 0,
    spikes = 0
  if (offA) {
    sameAlpha(a, offA)
    sameAlpha(b, offB)
  }
  for (let y = box[1]; y < box[3]; y++)
    for (let x = box[0]; x < box[2]; x++) {
      const i = 4 * (y * width + x)
      if (a[i + 3] !== 255 || b[i + 3] !== 255) continue
      let peak = 0
      for (let k = i; k < i + 3; k++) {
        const d = Math.abs((offA ? offA[k] - offB[k] : 0) - (a[k] - b[k]))
        sum += d
        squares += d * d
        peak = Math.max(peak, d)
      }
      if (peak >= 8) spikes++
      n++
    }
  assert.ok(n)
  return { pixels: n, mae: sum / (3 * n), rmse: Math.sqrt(squares / (3 * n)), peakAtLeast8: spikes }
}

/** Median 90–10% falloff and 50% position below the fringe in pose 3.
 * Use twelve vertical uninked profiles, [288,300) × [173,202). Interpolate
 * the first descending crossing after each column's strongest attenuation.
 * Values are in output pixels from the top edge. Reject missing edges. */
function fringe(run, gpu = false) {
  const on = frame(run, 'clean', gpu),
    off = frame(run, 'cleanOff', gpu)
  const widths = [],
    positions = []
  for (let x = 288; x < 300; x++) {
    const values = []
    for (let y = 173; y < 202; y++) {
      const i = (y * 560 + x) * 4
      assert.equal(on[i + 3], 255)
      values.push(Math.max(off[i] - on[i], off[i + 1] - on[i + 1], off[i + 2] - on[i + 2]))
    }
    const peak = Math.max(...values)
    assert.ok(peak >= 40)
    const start = values.indexOf(peak)
    const crossing = (t) => {
      for (let j = start + 1; j < values.length; j++)
        if (values[j] <= peak * t) return 173 + j - 0.5 + (values[j - 1] - peak * t) / (values[j - 1] - values[j])
      assert.fail('Missing falloff at x=' + x)
    }
    positions.push(crossing(0.5))
    widths.push(crossing(0.1) - crossing(0.9))
  }
  const median = (a) => {
    a.sort((u, v) => u - v)
    return (a[5] + a[6]) / 2
  }
  return { widthPx: median(widths), yPx: median(positions) }
}

const face = [246, 164, 397, 299]
for (const [id, suffix, width, box] of [
  ['3', '', 560, face],
  ['86', '86', 720, [315, 219, 498, 387]],
]) {
  const pair = (report.poses[id] = { face: box })
  const previous = 'Old' + suffix
  for (const [label, run] of [
    ['before', previous],
    ['after', 'New' + suffix],
  ]) {
    const summary = JSON.parse(readFileSync(join(root, run, 'comparison.json'), 'utf8'))
    const cpu = frame(run, 'lit'),
      gpu = frame(run, 'lit', true)
    const cpuOff = frame(run, 'off'),
      gpuOff = frame(run, 'off', true)
    for (const hardware of [false, true]) {
      sameAlpha(frame(previous, 'lit', hardware), frame(run, 'lit', hardware))
      assert.ok(frame(previous, 'off', hardware).equals(frame(run, 'off', hardware)))
    }
    pair[label] = {
      renderer: summary.lit.renderer,
      full: summary.lit.mean,
      beauty: difference(width, box, cpu, gpu),
      shadow: difference(width, box, cpu, gpu, cpuOff, gpuOff),
    }
    if (id === '3') {
      pair[label].cheek = difference(width, [281, 235, 361, 264], cpu, gpu, cpuOff, gpuOff)
      pair[label].fringe = { cpu: fringe(run), gpu: fringe(run, true) }
      pair[label].noInk = difference(
        width,
        box,
        frame(run, 'clean'),
        frame(run, 'clean', true),
        frame(run, 'cleanOff'),
        frame(run, 'cleanOff', true),
      )
    }
  }
  assert.ok(pair.after.shadow.mae < pair.before.shadow.mae)
  assert.ok(pair.after.beauty.mae < pair.before.beauty.mae)
}
for (const spp of [2, 4]) {
  const pair = (report.cpu[spp] = {})
  for (const [label, side] of [
    ['before', 'Old'],
    ['after', 'New'],
  ]) {
    const suffix = spp === 2 ? '2' : ''
    const run = side + suffix
    for (const variant of ['lit', 'clean', 'cleanOff'])
      sameAlpha(frame('Old' + suffix, variant), frame(run, variant))
    pair[label] = {
      beauty: difference(560, face, frame(run, 'lit'), frame('Ref', 'lit')),
      shadow: difference(
        560,
        face,
        frame(run, 'clean'),
        frame('Ref', 'clean'),
        frame(run, 'cleanOff'),
        frame('Ref', 'cleanOff'),
      ),
    }
  }
  assert.ok(pair.after.shadow.rmse < pair.before.shadow.rmse)
  assert.ok(pair.after.beauty.rmse < pair.before.beauty.rmse)
}
report.fringeReference = fringe('Ref')
const { cpu, gpu } = report.poses[3].after.fringe
assert.ok(Math.abs(cpu.widthPx - gpu.widthPx) < 0.5 && Math.abs(cpu.yPx - gpu.yPx) < 0.5)
report.nativeBuilds = Object.fromEntries(engines)
assert.notEqual(report.nativeBuilds.before, report.nativeBuilds.after)
writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
