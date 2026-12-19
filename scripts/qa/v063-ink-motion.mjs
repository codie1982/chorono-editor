/** Compare paired native outline and face-shadow planes. Arguments are width,
 * height, comma-separated shot starts, reference directory and candidate dirs.
 * A gap also resets history. Local translation from the reference is estimated
 * per 8 px block, within ±3 px. Larger motion and disocclusion need review. */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

import { crossings } from './ink-crossings.mjs'

const [w, h, cuts, reference, ...candidates] = process.argv.slice(2)
const width = Number(w), height = Number(h)
assert(Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0 && candidates.length)
const starts = new Set(cuts.split(',').map(Number))
const frames = readdirSync(reference).filter(f => /^frame_\d+\.outline\.f32$/.test(f)).sort()
assert(frames.length > 1)

/** Decode only validated single-channel coverage, or the alpha of RGBA32F. */
function plane(root, name, channels) {
  const bytes = readFileSync(join(root, name))
  assert.equal(bytes.length, width * height * channels * 4)
  return Float32Array.from({ length: width * height }, (_, i) => {
    const value = bytes.readFloatLE((i * channels + channels - 1) * 4)
    assert(Number.isFinite(value) && value >= -1e-5 && value <= 1.00001)
    return value
  })
}

/** Estimate motion from high-sample ink only so candidates share alignment.
 * Minimize L1 coverage error, preferring smaller shifts on ties. */
function offset(prev, curr, x, y, right, bottom) {
  let best = Infinity, shift = 0
  for (let dy = Math.max(-3, -y); dy <= Math.min(3, height - bottom); dy++)
    for (let dx = Math.max(-3, -x); dx <= Math.min(3, width - right); dx++) {
      const delta = dy * width + dx
      let error = (Math.abs(dx) + Math.abs(dy)) * 1e-7
      for (let j = y; j < bottom; j++) for (let i = x; i < right; i++) {
        const k = j * width + i
        error += Math.abs(curr[k] - prev[k + delta])
      }
      if (error < best) { shift = delta; best = error }
    }
  return shift
}

for (const root of candidates) {
  const sections = [false, true].map(vertical => ({ vertical, count: 0, source: 0, observed: 0, error: 0 }))
  let previous, motion = 0, count = 0, refInk = 0, area = 0, missing = 0, ghost = 0, shadow = 0
  for (const name of frames) {
    const frame = Number(name.split('.')[0].slice(6))
    const a = plane(reference, name, 4), b = plane(root, name, 4)
    for (const total of sections) {
      const sample = crossings(a, b, width, height, total.vertical)
      total.count += sample.count
      total.source += sample.source
      total.observed += sample.observed
      total.error += sample.error
    }
    const face = name.replace('.outline.', '.faceShadow.')
    const f = plane(reference, face, 1), g = plane(root, face, 1)
    if (starts.has(frame) || previous?.frame !== frame - 1) previous = undefined
    for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) {
      const right = Math.min(width, x + 8), bottom = Math.min(height, y + 8)
      const d = previous ? offset(previous.a, a, x, y, right, bottom) : 0
      for (let j = y; j < bottom; j++) for (let i = x; i < right; i++) {
        const k = j * width + i
        refInk += a[k]
        area += b[k]
        if (a[k] >= .5 && b[k] < .1) missing++
        shadow += Math.abs(f[k] - g[k])
        if (!previous) continue
        if (a[k] < .1 && previous.a[k] >= .5 && b[k] >= .5) ghost++
        motion += Math.abs((b[k] - a[k]) - (previous.b[k+d] - previous.a[k+d]))
        count++
      }
    }
    previous = { frame, a, b }
  }
  assert(count > 0 && refInk > 0)
  console.log(JSON.stringify({ root, frames: frames.length, pairs: count / width / height,
    flicker: motion / count, relativeInkArea: area / refInk, missing, ghostCandidates: ghost,
    crossings: sections.map(({ vertical, count, source, observed, error }) => ({
      axis: vertical ? 'y' : 'x', count, referencePx: count ? source / count : null,
      measuredPx: count ? observed / count : null, maePx: count ? error / count : null,
    })),
    faceShadowMAE: shadow / frames.length / width / height }))
}
